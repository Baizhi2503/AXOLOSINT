import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const USER_COOLDOWN_MS = 25_000;
const PHRASE_REPEAT_COOLDOWN_MS = 10 * 60 * 1000;
const SPAM_WINDOW_MS = 5 * 60 * 1000;
const MAX_REPEAT_STRIKES = 3;
const AUTO_MUTE_DURATION_MS = 60 * 60 * 1000;

const BATCH_FLUSH_MS = 1_000;
const MAX_BATCH_SIZE = 25;
const MAX_QUEUE_SIZE = 250;

export class StatAnalyzerPool {
  #profileService;
  #client = null;
  #workers = [];
  #rrIndex = 0;
  #userCooldowns = new Map();
  #processedMessageIds = new Set();
  #recentFingerprints = new Map();
  #phraseHistory = new Map();
  #spamStrikes = new Map();
  #queue = [];
  #pendingBatches = new Map();
  #flushTimer;
  #poolSize;

  constructor(profileService, poolSize = 2) {
    this.#profileService = profileService;
    this.#poolSize = poolSize;
    this.#spawnWorkers();
    this.#flushTimer = setInterval(() => this.#flushQueue(), BATCH_FLUSH_MS);
    this.#pruneTimer = setInterval(() => this.#pruneMaps(), 5 * 60 * 1000);
  }

  #pruneTimer;
  #stopped = false;

  #pruneMaps() {
    const now = Date.now();
    for (const [k, ts] of this.#userCooldowns) {
      if (now - ts > USER_COOLDOWN_MS * 2) this.#userCooldowns.delete(k);
    }
    for (const [k, fp] of this.#recentFingerprints) {
      if (now - fp.ts > 5 * 60 * 1000) this.#recentFingerprints.delete(k);
    }
    for (const [k, state] of this.#spamStrikes) {
      if (now - state.windowStart > SPAM_WINDOW_MS && state.mutedUntil <= now) {
        this.#spamStrikes.delete(k);
      }
    }
    for (const [k, phrases] of this.#phraseHistory) {
      for (const [pat, ts] of phrases) {
        if (now - ts >= PHRASE_REPEAT_COOLDOWN_MS) phrases.delete(pat);
      }
      if (phrases.size === 0) this.#phraseHistory.delete(k);
    }
  }

  destroy() {
    this.#stopped = true;
    clearInterval(this.#flushTimer);
    clearInterval(this.#pruneTimer);
    for (const w of this.#workers) {
      if (w && !w.killed) w.kill();
    }
    this.#workers = [];
  }

  attachClient(client) {
    this.#client = client;
  }

  #resolveBinaryPath() {
    const isWin = process.platform === 'win32';
    const base = path.join(process.cwd(), 'engines', 'rust', 'axo-sentiment');
    return isWin && fs.existsSync(`${base}.exe`) ? `${base}.exe` : base;
  }

  #spawnWorkers() {
    const binaryPath = this.#resolveBinaryPath();
    const phrasesPath = path.join(__dirname, 'phrases.json');

    if (!fs.existsSync(binaryPath)) {
      console.warn(`[StatAnalyzerPool] Rust binary not found at ${binaryPath}. Message scoring disabled.`);
      return;
    }

    for (let i = 0; i < this.#poolSize; i++) {
      this.#startSingleWorker(i, binaryPath, phrasesPath);
    }
  }

  #startSingleWorker(slot, binaryPath, phrasesPath) {
    const child = spawn(binaryPath, [phrasesPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    child.stderr.on('data', () => {});
    child.stdin.on('error', () => {});
    child.on('error', (err) => {
      console.error(`[StatAnalyzerPool] Worker ${slot} error:`, err.message);
    });

    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      try {
        const parsed = JSON.parse(line);
        const meta = this.#pendingBatches.get(parsed.batch_id);
        if (!meta) return;
        this.#pendingBatches.delete(parsed.batch_id);

        for (const [userId, hits] of Object.entries(parsed.hits || {})) {
          this.#processUserHits(meta.guildId, userId, hits);
        }
      } catch {
      }
    });

    child.on('exit', () => {
      rl.close();
      if (!this.#stopped) {
        setTimeout(() => this.#startSingleWorker(slot, binaryPath, phrasesPath), 2000);
      }
    });

    this.#workers[slot] = child;
  }

  #normalizeAndHash(text) {
    const collapsed = text
      .toLowerCase()
      .replace(/(.)\1{2,}/g, '$1$1')
      .replace(/\s+/g, ' ')
      .trim();

    return crypto.createHash('blake2s256').update(collapsed).digest('hex').slice(0, 16);
  }

  async #processUserHits(guildId, userId, hits) {
    if (!Array.isArray(hits) || !hits.length) return;

    const now = Date.now();
    const userKey = `${guildId}:${userId}`;

    let userPhrases = this.#phraseHistory.get(userKey);
    if (!userPhrases) {
      userPhrases = new Map();
      this.#phraseHistory.set(userKey, userPhrases);
    }

    for (const [pat, ts] of userPhrases.entries()) {
      if (now - ts >= PHRASE_REPEAT_COOLDOWN_MS) {
        userPhrases.delete(pat);
      }
    }

    const acceptedHits = [];
    const repeatedHits = [];

    for (const hit of hits) {
      const lastUsed = userPhrases.get(hit.pattern);
      if (lastUsed && now - lastUsed < PHRASE_REPEAT_COOLDOWN_MS) {
        repeatedHits.push(hit);
      } else {
        userPhrases.set(hit.pattern, now);
        acceptedHits.push(hit);
      }
    }

    if (repeatedHits.length > 0) {
      const targetedStats = new Set();
      for (const h of repeatedHits) {
        if ((h.anger || 0) > 0) targetedStats.add('anger');
        if ((h.kindness || 0) > 0) targetedStats.add('kindness');
        if ((h.charm || 0) > 0) targetedStats.add('charm');
        if ((h.intellect || 0) > 0) targetedStats.add('intellect');
        if ((h.joy || 0) > 0) targetedStats.add('joy');
      }

      await this.#recordSpamStrike(
        guildId,
        userId,
        repeatedHits.map((h) => h.pattern),
        [...targetedStats],
        now
      );
    }

    if (!acceptedHits.length) return;

    const netDelta = {
      anger: 0,
      kindness: 0,
      charm: 0,
      intellect: 0,
      joy: 0,
      matched_phrases: [],
    };

    for (const h of acceptedHits) {
      netDelta.anger = Math.max(-10, Math.min(10, netDelta.anger + (h.anger || 0)));
      netDelta.kindness = Math.max(-10, Math.min(10, netDelta.kindness + (h.kindness || 0)));
      netDelta.charm = Math.max(-10, Math.min(10, netDelta.charm + (h.charm || 0)));
      netDelta.intellect = Math.max(-10, Math.min(10, netDelta.intellect + (h.intellect || 0)));
      netDelta.joy = Math.max(-10, Math.min(10, netDelta.joy + (h.joy || 0)));
      if (!netDelta.matched_phrases.includes(h.pattern)) {
        netDelta.matched_phrases.push(h.pattern);
      }
    }

    this.#profileService.queueStatDelta(guildId, userId, netDelta, 1);
  }

  async #recordSpamStrike(guildId, userId, repeatedPatterns, targetedStats, now) {
    const userKey = `${guildId}:${userId}`;
    let state = this.#spamStrikes.get(userKey);

    if (!state || now - state.windowStart > SPAM_WINDOW_MS) {
      state = { count: 0, windowStart: now, mutedUntil: 0, targetedStats: new Set() };
    }

    if (state.mutedUntil > now) return;

    state.count += 1;
    for (const stat of targetedStats) {
      state.targetedStats.add(stat);
    }
    this.#spamStrikes.set(userKey, state);

    if (state.count >= MAX_REPEAT_STRIKES) {
      const statsToPunish = state.targetedStats.size > 0 ? [...state.targetedStats] : ['charm'];
      state.mutedUntil = now + AUTO_MUTE_DURATION_MS;
      state.count = 0;
      state.targetedStats.clear();

      const sampleWord = repeatedPatterns[0] || 'trigger phrase';
      const penaltyDeltas = {};
      for (const stat of statsToPunish) {
        penaltyDeltas[stat] = -10;
      }

      const reason = `Automated 1-hour mute & -10 ${statsToPunish.join('/')} penalty for spamming "${sampleWord}"`;

      await this.#profileService.adjustStats(
        guildId,
        userId,
        penaltyDeltas,
        `Stat Spam Penalty ("${sampleWord}")`
      );

      if (this.#client?.moderationAction) {
        await this.#client.moderationAction.applySystemMute(
          this.#client,
          guildId,
          userId,
          AUTO_MUTE_DURATION_MS,
          reason
        );
      }
    }
  }

  enqueueMessage(message) {
    if (!this.#workers.length) return;
    if (!message.guildId || message.author.bot) return;

    if (this.#processedMessageIds.has(message.id)) return;
    this.#processedMessageIds.add(message.id);
    setTimeout(() => this.#processedMessageIds.delete(message.id), 5 * 60 * 1000);

    const userKey = `${message.guildId}:${message.author.id}`;
    const strikeState = this.#spamStrikes.get(userKey);
    if (strikeState && strikeState.mutedUntil > Date.now()) return;

    const content = message.content?.trim();
    if (!content || content.length < 2 || content.length > 1000) return;

    const alphaCount = (content.match(/[a-zA-Z0-9]/g) || []).length;
    if (alphaCount < 2) return;

    const now = Date.now();
    const fingerprint = this.#normalizeAndHash(content);
    const prevFp = this.#recentFingerprints.get(userKey);

    if (prevFp && prevFp.hash === fingerprint && now - prevFp.ts < 5 * 60 * 1000) {
      return;
    }
    this.#recentFingerprints.set(userKey, { hash: fingerprint, ts: now });

    const lastScored = this.#userCooldowns.get(userKey) || 0;
    if (now - lastScored < USER_COOLDOWN_MS) return;

    if (this.#queue.length >= MAX_QUEUE_SIZE) return;

    this.#userCooldowns.set(userKey, now);
    this.#queue.push({
      guildId: message.guildId,
      id: message.id,
      user_id: message.author.id,
      content,
    });

    if (this.#queue.length >= MAX_BATCH_SIZE) {
      this.#flushQueue();
    }
  }

  #flushQueue() {
    if (!this.#queue.length || !this.#workers.length) return;

    const items = this.#queue.splice(0, MAX_BATCH_SIZE);
    const byGuild = new Map();

    for (const item of items) {
      if (!byGuild.has(item.guildId)) byGuild.set(item.guildId, []);
      byGuild.get(item.guildId).push({
        id: item.id,
        user_id: item.user_id,
        content: item.content,
      });
    }

    for (const [guildId, messages] of byGuild.entries()) {
      const worker = this.#workers[this.#rrIndex % this.#workers.length];
      this.#rrIndex += 1;
      if (!worker || !worker.stdin.writable) continue;

      const batchId = crypto.randomBytes(6).toString('hex');
      this.#pendingBatches.set(batchId, { guildId, createdAt: Date.now() });

      setTimeout(() => this.#pendingBatches.delete(batchId), 10_000);

      worker.stdin.write(`${JSON.stringify({ batch_id: batchId, messages })}\n`);
    }
  }
}