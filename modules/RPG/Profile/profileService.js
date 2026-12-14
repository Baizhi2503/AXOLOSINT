import crypto from 'node:crypto';
import { computeOperatorPerks } from './statPerks.js';

export const STAT_KEYS = ['anger', 'kindness', 'charm', 'intellect', 'joy'];

export const DEFAULT_STATS = {
  anger: 10.0,
  kindness: 10.0,
  charm: 10.0,
  intellect: 10.0,
  joy: 10.0,
};

export const DEFAULT_CUSTOMIZATION = {
  likes: 'Not set yet',
  dislikes: 'Not set yet',
  dreamRole: 'OPERATOR',
  quote: 'Exploring the digital frontier.',
  bestFriend: 'AXO',
  theme: 'protocol_pink',
};

export function round1(val) {
  return Math.round((Number(val) || 0) * 10) / 10;
}

export class ProfileService {
  #db;
  #statLogger;
  #client = null;
  #pendingWrites = new Map();
  #processedBatchIds = new Set();
  #leaderboardCache = new Map();
  #flushInterval;
  #lastTopRoleSync = new Map();
  #profileLocks = new Map();
  #decayAlignTimer = null;
  #decayInterval = null;

  constructor(db, statLogger = null) {
    this.#db = db;
    this.#statLogger = statLogger;
    this.#flushInterval = setInterval(() => this.flushWrites(), 10_000);
  }

  attachClient(client) {
    this.#client = client;
    this.startHourlyDegradation();
  }

  startHourlyDegradation() {
    if (this.#decayAlignTimer) clearTimeout(this.#decayAlignTimer);
    if (this.#decayInterval) clearInterval(this.#decayInterval);

    const HOUR_MS = 60 * 60 * 1000;
    const msUntilNextHour = HOUR_MS - (Date.now() % HOUR_MS);
    this.#decayAlignTimer = setTimeout(() => {
      this.runHourlyDegradation().catch((err) => {
        console.error('[ProfileService] Hourly degradation failed:', err);
      });
      this.#decayInterval = setInterval(() => {
        this.runHourlyDegradation().catch((err) => {
          console.error('[ProfileService] Hourly degradation failed:', err);
        });
      }, HOUR_MS);
    }, msUntilNextHour);
  }

  async runHourlyDegradation() {
    const col = this.#db.collection('profiles');
    const docs = await col
      .find({
        $or: STAT_KEYS.map((k) => ({ [`stats.${k}`]: { $gt: 10.0 } })),
      })
      .toArray();

    if (!docs.length) return;

    const MAX_HOURLY_DECAY = 1.5;
    const ACTIVITY_K = 0.08;
    const ops = [];
    const touchedGuilds = new Set();

    for (const doc of docs) {
      const recentMsgs = Math.max(0, Number(doc.hourlyMessages || 0));
      // Smooth saturating curve: 0 msgs -> 0.0, 10 msgs -> 0.55, 30+ msgs -> 0.91+
      const activityFactor = 1 - Math.exp(-ACTIVITY_K * recentMsgs);
      const guild = this.#client?.guilds?.cache?.get(doc.guildId);
      const member = guild?.members?.cache?.get(doc.userId) || null;
      const { topRoleCount } = computeOperatorPerks(null, member);
      const hoardDecayMult = topRoleCount >= 4 ? 9.0 : 1.0;

      const setFields = { hourlyMessages: 0, updatedAt: new Date() };
      let changed = false;

      for (const stat of STAT_KEYS) {
        const cur = round1(doc.stats?.[stat] ?? 10.0);
        if (cur <= 10.0) continue;

        const excessRatio = Math.max(0, Math.min(1, (cur - 10.0) / 90.0));
        const rawDecay = MAX_HOURLY_DECAY * activityFactor * (0.25 + 0.75 * excessRatio) * hoardDecayMult;
        const decay = round1(rawDecay);

        if (decay > 0) {
          setFields[`stats.${stat}`] = Math.max(10.0, round1(cur - decay));
          changed = true;
        }
      }

      if (changed || recentMsgs > 0) {
        touchedGuilds.add(doc.guildId);
        ops.push({
          updateOne: {
            filter: { _id: doc._id },
            update: { $set: setFields },
          },
        });
      }
    }

    if (ops.length > 0) {
      await col.bulkWrite(ops, { ordered: false }).catch((err) => {
        console.error('[ProfileService] Degradation bulkWrite failed:', err);
      });
      this.#leaderboardCache.clear();
      for (const guildId of touchedGuilds) {
        await this.syncTopStatRoles(guildId, true);
      }
    }
  }

  async #getNextAgentNumber(guildId) {
    const res = await this.#db.collection('counters').findOneAndUpdate(
      { _id: `agent_num:${guildId}` },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' }
    );
    return Number(res?.seq ?? 1);
  }

  #normalizeProfile(doc) {
    const rawStats = doc.stats || {};
    const stats = {};
    for (const k of STAT_KEYS) {
      stats[k] = round1(rawStats[k] ?? 10.0);
    }

    return {
      ...doc,
      stats,
      wallet: round1(doc.wallet ?? 100),
      netWorth: round1(doc.netWorth ?? 100),
      health: Math.max(0, Math.min(100, round1(doc.health ?? 100))),
      maxHealth: 100,
      stamina: Math.max(0, Math.min(100, round1(doc.stamina ?? 100))),
      maxStamina: 100,
      xp: Math.max(0, Math.floor(Number(doc.xp ?? 0))),
      level: Math.max(1, Math.floor(Number(doc.level ?? 1))),
      kills: Math.max(0, Math.floor(Number(doc.kills ?? 0))),
      deaths: Math.max(0, Math.floor(Number(doc.deaths ?? 0))),
      portfolio: doc.portfolio || {},
      inventory: doc.inventory || {},
      activeBuffs: Array.isArray(doc.activeBuffs) ? doc.activeBuffs : [],
      loginBonuses: doc.loginBonuses || {},
      customization: { ...DEFAULT_CUSTOMIZATION, ...(doc.customization || {}) },
    };
  }

  async getOrCreateProfile(guildId, userId) {
    const lockKey = `${guildId}:${userId}`;
    if (this.#profileLocks.has(lockKey)) {
      return this.#profileLocks.get(lockKey);
    }

    const promise = this.#getOrCreateProfileInternal(guildId, userId).finally(() => {
      this.#profileLocks.delete(lockKey);
    });
    this.#profileLocks.set(lockKey, promise);
    return promise;
  }

  async #getOrCreateProfileInternal(guildId, userId) {
    const col = this.#db.collection('profiles');
    const existing = await col.findOne({ guildId, userId });

    if (existing) {
      const patches = {};
      if (!existing.agentNumber) {
        patches.agentNumber = await this.#getNextAgentNumber(guildId);
        existing.agentNumber = patches.agentNumber;
      }
      if (existing.wallet === undefined) patches.wallet = 100;
      if (existing.netWorth === undefined) patches.netWorth = 100;
      if (existing.health === undefined) patches.health = 100;
      if (existing.stamina === undefined) patches.stamina = 100;
      if (existing.xp === undefined) patches.xp = 0;
      if (existing.level === undefined) patches.level = 1;
      if (existing.kills === undefined) patches.kills = 0;
      if (existing.deaths === undefined) patches.deaths = 0;

      if (Object.keys(patches).length > 0) {
        await col.updateOne({ guildId, userId }, { $set: patches });
      }
      return this.#normalizeProfile({ ...existing, ...patches });
    }

    const agentNumber = await this.#getNextAgentNumber(guildId);
    const fresh = {
      guildId,
      userId,
      agentNumber,
      stats: { ...DEFAULT_STATS },
      wallet: 100,
      netWorth: 100,
      health: 100,
      stamina: 100,
      xp: 0,
      level: 1,
      kills: 0,
      deaths: 0,
      portfolio: {},
      inventory: {},
      activeBuffs: [],
      loginBonuses: {},
      customization: { ...DEFAULT_CUSTOMIZATION },
      badges: [],
      messagesScored: 0,
      updatedAt: new Date(),
    };

    await col.updateOne(
      { guildId, userId },
      { $setOnInsert: fresh },
      { upsert: true }
    );
    return this.#normalizeProfile(fresh);
  }

  async getMemberPerks(guildId, userId) {
    const profile = await this.getOrCreateProfile(guildId, userId);
    let member = null;
    if (this.#client) {
      const guild = await this.#client.guilds.fetch(guildId).catch(() => null);
      if (guild) {
        member = await guild.members.fetch(userId).catch(() => null);
      }
    }
    return { profile, member, perks: computeOperatorPerks(profile, member) };
  }

  getActiveMultiplier(profile, buffType) {
    const now = Date.now();
    const matching = (profile.activeBuffs || []).filter(
      (b) => b.type === buffType && Number(b.expiresAt || 0) > now
    );
    if (!matching.length) return 1.0;

    let mult = 1.0;
    for (const b of matching) {
      mult *= Number(b.multiplier || 1.0);
    }
    return round1(Math.max(0.0, Math.min(6.0, mult)));
  }

  async addCurrency(guildId, userId, amount, countTowardNetWorth = true) {
    const cleanAmount = round1(amount);
    if (cleanAmount <= 0) return null;

    await this.getOrCreateProfile(guildId, userId);

    const incFields = { wallet: cleanAmount };
    if (countTowardNetWorth) {
      incFields.netWorth = cleanAmount;
    }

    const res = await this.#db.collection('profiles').findOneAndUpdate(
      { guildId, userId },
      {
        $inc: incFields,
        $set: { updatedAt: new Date() },
      },
      { returnDocument: 'after' }
    );

    this.#leaderboardCache.clear();
    const updated = res && 'value' in res ? res.value : res;
    return updated ? this.#normalizeProfile(updated) : null;
  }

  async spendCurrency(guildId, userId, amount) {
    const cost = round1(amount);
    if (cost <= 0) return { ok: true, profile: await this.getOrCreateProfile(guildId, userId) };

    await this.getOrCreateProfile(guildId, userId);

    const res = await this.#db.collection('profiles').findOneAndUpdate(
      { guildId, userId, wallet: { $gte: cost } },
      {
        $inc: { wallet: -cost },
        $set: { updatedAt: new Date() },
      },
      { returnDocument: 'after' }
    );

    this.#leaderboardCache.clear();
    const updated = res && 'value' in res ? res.value : res;
    if (!updated) {
      return { ok: false, reason: 'Insufficient funds in your wallet.' };
    }

    return { ok: true, profile: this.#normalizeProfile(updated) };
  }

  async recordKillDeath(guildId, victimId, killerId = null) {
    await this.getOrCreateProfile(guildId, victimId);
    await this.#db.collection('profiles').updateOne(
      { guildId, userId: victimId },
      { $inc: { deaths: 1 }, $set: { updatedAt: new Date() } }
    );

    if (killerId && killerId !== victimId) {
      await this.getOrCreateProfile(guildId, killerId);
      await this.#db.collection('profiles').updateOne(
        { guildId, userId: killerId },
        { $inc: { kills: 1 }, $set: { updatedAt: new Date() } }
      );
    }

    this.#leaderboardCache.clear();
  }

  async modifyVitals(
    guildId,
    userId,
    { healthDelta = 0, staminaDelta = 0, reason = 'Vitals Update', killerId = null } = {}
  ) {
    const profile = await this.getOrCreateProfile(guildId, userId);

    let effectiveHealthDelta = round1(healthDelta);
    if (effectiveHealthDelta < 0) {
      const defenseMult = this.getActiveMultiplier(profile, 'defense');
      if (defenseMult > 0 && defenseMult !== 1.0) {
        effectiveHealthDelta = round1(effectiveHealthDelta / defenseMult);
      }
    }

    const nextHealth = Math.max(0, Math.min(100, round1(profile.health + effectiveHealthDelta)));
    const nextStamina = Math.max(0, Math.min(100, round1(profile.stamina + round1(staminaDelta))));

    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      {
        $set: {
          health: nextHealth,
          stamina: nextStamina,
          updatedAt: new Date(),
        },
      }
    );

    if (nextHealth <= 0 && profile.health > 0 && this.#client?.deathService) {
      await this.#client.deathService.killUser(guildId, userId, reason, killerId);
    }

    return { health: nextHealth, stamina: nextStamina, died: nextHealth <= 0 };
  }

  async grantRandomLevelStats(guildId, userId) {
    const statCount = Math.floor(Math.random() * 2) + 2;
    const shuffled = [...STAT_KEYS].sort(() => Math.random() - 0.5).slice(0, statCount);
    const deltas = {};

    for (const stat of shuffled) {
      deltas[stat] = round1(3.0 + Math.random() * 2.0);
    }

    await this.adjustStats(guildId, userId, deltas, 'Level Up Bonus');
    return deltas;
  }

  queueStatDelta(guildId, userId, deltas, messageCount = 1) {
    const key = `${guildId}:${userId}`;
    const current = this.#pendingWrites.get(key) || {
      guildId,
      userId,
      anger: 0,
      kindness: 0,
      charm: 0,
      intellect: 0,
      joy: 0,
      messagesScored: 0,
    };

    for (const stat of STAT_KEYS) {
      current[stat] = round1(current[stat] + Number(deltas[stat] || 0));
    }
    current.messagesScored += messageCount;
    this.#pendingWrites.set(key, current);

    const triggers =
      Array.isArray(deltas.matched_phrases) && deltas.matched_phrases.length
        ? deltas.matched_phrases.map((p) => `"${p}"`).join(', ')
        : 'Chat';

    this.#statLogger?.record(guildId, userId, deltas, triggers);
  }

  async adjustStats(guildId, userId, deltas, source = 'Activity') {
    const hasDelta = STAT_KEYS.some((stat) => round1(deltas[stat] || 0) !== 0);
    if (!hasDelta) return;

    const { profile, perks } = await this.getMemberPerks(guildId, userId);
    const statsPotionMult = this.getActiveMultiplier(profile, 'stats_xp');
    const joyMult = perks.joyStatMultiplier;

    const effectiveDeltas = {};
    const setFields = { updatedAt: new Date() };

    for (const stat of STAT_KEYS) {
      let delta = round1(deltas[stat] || 0);
      if (delta > 0) {
        delta = round1(delta * joyMult * statsPotionMult);
      }
      effectiveDeltas[stat] = delta;

      setFields[`stats.${stat}`] = {
        $round: [
          {
            $max: [0, { $min: [100, { $add: [{ $ifNull: [`$stats.${stat}`, 10.0] }, delta] }] }],
          },
          1,
        ],
      };
    }

    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      [{ $set: setFields }]
    );

    this.#leaderboardCache.clear();
    this.#statLogger?.record(guildId, userId, effectiveDeltas, source);
    await this.syncTopStatRoles(guildId);
  }

  async getLeaderboard(guildId, category = 'average', limit = 10) {
    const validCategories = ['average', 'level', 'kills', 'deaths', 'netWorth', 'wallet', ...STAT_KEYS];
    const safeCategory = validCategories.includes(category) ? category : 'average';
    const cacheKey = `${guildId}:${safeCategory}:${limit}`;

    const cached = this.#leaderboardCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const col = this.#db.collection('profiles');
    const fieldMap = {
      average: 'averageScore',
      level: 'level',
      kills: 'kills',
      deaths: 'deaths',
      netWorth: 'netWorth',
      wallet: 'wallet',
    };
    const sortField = fieldMap[safeCategory] || `stats.${safeCategory}`;

    const pipeline = [
      { $match: { guildId } },
      {
        $addFields: {
          averageScore: {
            $round: [
              {
                $avg: [
                  { $ifNull: ['$stats.anger', 10.0] },
                  { $ifNull: ['$stats.kindness', 10.0] },
                  { $ifNull: ['$stats.charm', 10.0] },
                  { $ifNull: ['$stats.intellect', 10.0] },
                  { $ifNull: ['$stats.joy', 10.0] },
                ],
              },
              1,
            ],
          },
        },
      },
      {
        $sort:
          safeCategory === 'level'
            ? { level: -1, xp: -1, agentNumber: 1 }
            : { [sortField]: -1, messagesScored: -1, agentNumber: 1 },
      },
      { $limit: limit },
      {
        $project: {
          _id: 0,
          userId: 1,
          agentNumber: 1,
          stats: 1,
          averageScore: 1,
          level: 1,
          xp: 1,
          kills: 1,
          deaths: 1,
          netWorth: 1,
          wallet: 1,
        },
      },
    ];

    const topEntries = await col.aggregate(pipeline).toArray();

    this.#leaderboardCache.set(cacheKey, {
      data: topEntries,
      expiresAt: Date.now() + 20_000,
    });

    return topEntries;
  }

  async getUserRank(guildId, userId, category = 'average') {
    const profile = await this.getOrCreateProfile(guildId, userId);
    const s = profile.stats;
    const avg = round1(
      ((s.anger ?? 10) + (s.kindness ?? 10) + (s.charm ?? 10) + (s.intellect ?? 10) + (s.joy ?? 10)) / 5
    );

    const col = this.#db.collection('profiles');

    if (category === 'average') {
      const higherCount = await col
        .aggregate([
          { $match: { guildId } },
          {
            $addFields: {
              averageScore: {
                $round: [
                  {
                    $avg: [
                      { $ifNull: ['$stats.anger', 10.0] },
                      { $ifNull: ['$stats.kindness', 10.0] },
                      { $ifNull: ['$stats.charm', 10.0] },
                      { $ifNull: ['$stats.intellect', 10.0] },
                      { $ifNull: ['$stats.joy', 10.0] },
                    ],
                  },
                  1,
                ],
              },
            },
          },
          { $match: { averageScore: { $gt: avg } } },
          { $count: 'count' },
        ])
        .toArray();

      return { rank: (higherCount[0]?.count ?? 0) + 1, score: avg };
    }

    const topFields = ['level', 'kills', 'deaths', 'netWorth', 'wallet'];
    if (topFields.includes(category)) {
      const userVal = Number(profile[category] ?? 0);
      const higherCount = await col.countDocuments({
        guildId,
        [category]: { $gt: userVal },
      });
      return { rank: higherCount + 1, score: userVal };
    }

    const userVal = round1(s[category] ?? 10.0);
    const higherCount = await col.countDocuments({
      guildId,
      [`stats.${category}`]: { $gt: userVal },
    });

    return { rank: higherCount + 1, score: userVal };
  }

  async syncTopStatRoles(guildId, force = false) {
    if (!this.#client || !guildId) return;

    const now = Date.now();
    const last = this.#lastTopRoleSync.get(guildId) || 0;
    if (!force && now - last < 15_000) return;
    this.#lastTopRoleSync.set(guildId, now);

    const guild = await this.#client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return;

    const botMember = guild.members.me;
    if (!botMember) return;

    if (guild.members.cache.size < guild.memberCount) {
      await guild.members.fetch().catch(() => {});
    }

    const roleResolvers = {
      anger: { env: process.env.TOP_ANGER_ROLE_ID, name: '#1 anger' },
      kindness: { env: process.env.TOP_KIND_ROLE_ID, name: '#1 kind' },
      charm: { env: process.env.TOP_CHARM_ROLE_ID, name: '#1 charm' },
      intellect: { env: process.env.TOP_INTELLECT_ROLE_ID, name: '#1 intellect' },
      joy: { env: process.env.TOP_JOY_ROLE_ID, name: '#1 joy' },
    };

    const allRoles = guild.roles.cache.size ? guild.roles.cache : await guild.roles.fetch();

    for (const stat of STAT_KEYS) {
      const cfg = roleResolvers[stat];
      const role =
        (cfg.env?.trim() && allRoles.get(cfg.env.trim())) ||
        allRoles.find((r) => r.name.toLowerCase().trim() === cfg.name);

      if (!role || role.managed || role.position >= botMember.roles.highest.position) {
        continue;
      }

      const topList = await this.getLeaderboard(guildId, stat, 1);
      const winnerId = topList[0]?.userId || null;

      for (const [memberId, member] of role.members) {
        if (memberId !== winnerId) {
          await member.roles.remove(role.id, `Lost #1 ${stat.toUpperCase()} spot`).catch(() => {});
        }
      }

      if (winnerId) {
        const winnerMember = await guild.members.fetch(winnerId).catch(() => null);
        if (winnerMember && !winnerMember.roles.cache.has(role.id)) {
          await winnerMember.roles.add(role.id, `Claimed #1 ${stat.toUpperCase()} spot`).catch(() => {});
        }
      }
    }
  }

  async updateCustomization(guildId, userId, customization) {
    const existing = await this.getOrCreateProfile(guildId, userId);
    const prev = existing.customization || DEFAULT_CUSTOMIZATION;

    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      {
        $set: {
          customization: {
            likes: customization.likes ?? prev.likes,
            dislikes: customization.dislikes ?? prev.dislikes,
            dreamRole: customization.dreamRole ?? prev.dreamRole,
            quote: customization.quote ?? prev.quote,
            bestFriend: customization.bestFriend ?? prev.bestFriend,
            theme: customization.theme ?? prev.theme ?? DEFAULT_CUSTOMIZATION.theme,
          },
          updatedAt: new Date(),
        },
      }
    );
  }

  async markTagAdopted(guildId, userId) {
    await this.#db.collection('profiles').updateOne(
      { guildId, userId, tagAdoptedAt: { $exists: false } },
      { $set: { tagAdoptedAt: Date.now(), updatedAt: new Date() } }
    );
  }

  async clearTagAdopted(guildId, userId) {
    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      { $unset: { tagAdoptedAt: '' }, $set: { updatedAt: new Date() } }
    );
  }

  async setTheme(guildId, userId, theme) {
    await this.getOrCreateProfile(guildId, userId);
    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      {
        $set: {
          'customization.theme': theme,
          updatedAt: new Date(),
        },
      }
    );
  }

  async flushWrites() {
    if (this.#pendingWrites.size === 0) return;

    const batchId = crypto.randomBytes(6).toString('hex');
    if (this.#processedBatchIds.has(batchId)) return;
    this.#processedBatchIds.add(batchId);
    setTimeout(() => this.#processedBatchIds.delete(batchId), 60_000);

    const batch = Array.from(this.#pendingWrites.values());
    this.#pendingWrites.clear();
    this.#leaderboardCache.clear();

    const ops = [];
    const touchedGuilds = new Set();

    for (const item of batch) {
      touchedGuilds.add(item.guildId);
      const { profile, perks } = await this.getMemberPerks(item.guildId, item.userId);
      const statsPotionMult = this.getActiveMultiplier(profile, 'stats_xp');
      const joyMult = perks.joyStatMultiplier;

      const setFields = {
        messagesScored: { $add: [{ $ifNull: ['$messagesScored', 0] }, item.messagesScored] },
        hourlyMessages: { $add: [{ $ifNull: ['$hourlyMessages', 0] }, item.messagesScored] },
        lastFlushBatchId: batchId,
        updatedAt: new Date(),
      };

      for (const stat of STAT_KEYS) {
        let delta = round1(item[stat] || 0);
        if (delta > 0) {
          delta = round1(delta * joyMult * statsPotionMult);
        }
        setFields[`stats.${stat}`] = {
          $round: [
            {
              $max: [0, { $min: [100, { $add: [{ $ifNull: [`$stats.${stat}`, 10.0] }, delta] }] }],
            },
            1,
          ],
        };
      }

      ops.push({
        updateOne: {
          filter: { guildId: item.guildId, userId: item.userId },
          update: [{ $set: setFields }],
        },
      });
    }

    await this.#db.collection('profiles').bulkWrite(ops, { ordered: false }).catch((err) => {
      console.error('[ProfileService] Bulk stat write failed:', err);
    });

    for (const guildId of touchedGuilds) {
      await this.syncTopStatRoles(guildId);
    }
  }

  destroy() {
    clearInterval(this.#flushInterval);
    if (this.#decayAlignTimer) clearTimeout(this.#decayAlignTimer);
    if (this.#decayInterval) clearInterval(this.#decayInterval);
  }
}