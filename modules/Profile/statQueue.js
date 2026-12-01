import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const USER_COOLDOWN_MS = 25_000;
const BATCH_FLUSH_MS = 1_000;
const MAX_BATCH_SIZE = 25;
const MAX_QUEUE_SIZE = 250;

export class StatAnalyzerPool {
  #profileService;
  #workers = [];
  #rrIndex = 0;
  #userCooldowns = new Map();
  #queue = [];
  #pendingBatches = new Map();
  #flushTimer;
  #poolSize;

  constructor(profileService, poolSize = 2) {
    this.#profileService = profileService;
    this.#poolSize = poolSize;
    this.#spawnWorkers();
    this.#flushTimer = setInterval(() => this.#flushQueue(), BATCH_FLUSH_MS);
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

    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      try {
        const parsed = JSON.parse(line);
        const meta = this.#pendingBatches.get(parsed.batch_id);
        if (!meta) return;
        this.#pendingBatches.delete(parsed.batch_id);

        for (const [userId, delta] of Object.entries(parsed.deltas || {})) {
          this.#profileService.queueStatDelta(meta.guildId, userId, delta, 1);
        }
      } catch {
      }
    });

    child.on('exit', () => {
      rl.close();
      setTimeout(() => this.#startSingleWorker(slot, binaryPath, phrasesPath), 2000);
    });

    this.#workers[slot] = child;
  }

  enqueueMessage(message) {
    if (!this.#workers.length) return;
    if (!message.guildId || message.author.bot) return;

    const content = message.content?.trim();
    if (!content || content.length < 2 || content.length > 1000) return;

    const rateKey = `${message.guildId}:${message.author.id}`;
    const now = Date.now();
    const lastScored = this.#userCooldowns.get(rateKey) || 0;
    if (now - lastScored < USER_COOLDOWN_MS) return;

    if (this.#queue.length >= MAX_QUEUE_SIZE) return;

    this.#userCooldowns.set(rateKey, now);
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