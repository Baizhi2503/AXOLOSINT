import crypto from 'node:crypto';

export const STAT_KEYS = ['anger', 'kindness', 'charm', 'intellect', 'joy'];

export const DEFAULT_STATS = {
  anger: 10,
  kindness: 10,
  charm: 10,
  intellect: 10,
  joy: 10,
};

export const DEFAULT_CUSTOMIZATION = {
  likes: 'Not set yet',
  dislikes: 'Not set yet',
  dreamRole: 'OPERATOR',
  quote: 'Exploring the digital frontier.',
  bestFriend: 'AXO',
  theme: 'protocol_pink',
};

export class ProfileService {
  #db;
  #statLogger;
  #pendingWrites = new Map();
  #processedBatchIds = new Set();
  #leaderboardCache = new Map();
  #flushInterval;

  constructor(db, statLogger = null) {
    this.#db = db;
    this.#statLogger = statLogger;
    this.#flushInterval = setInterval(() => this.flushWrites(), 10_000);
  }

  async #getNextAgentNumber(guildId) {
    const res = await this.#db.collection('counters').findOneAndUpdate(
      { _id: `agent_num:${guildId}` },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' }
    );
    return Number(res?.seq ?? 1);
  }

  async getOrCreateProfile(guildId, userId) {
    const col = this.#db.collection('profiles');
    const existing = await col.findOne({ guildId, userId });
    if (existing) {
      if (!existing.agentNumber) {
        const agentNumber = await this.#getNextAgentNumber(guildId);
        await col.updateOne({ guildId, userId }, { $set: { agentNumber } });
        existing.agentNumber = agentNumber;
      }
      return {
        ...existing,
        customization: { ...DEFAULT_CUSTOMIZATION, ...(existing.customization || {}) },
      };
    }

    const agentNumber = await this.#getNextAgentNumber(guildId);
    const fresh = {
      guildId,
      userId,
      agentNumber,
      stats: { ...DEFAULT_STATS },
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
    return fresh;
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
      current[stat] += Number(deltas[stat] || 0);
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
    const hasDelta = STAT_KEYS.some((stat) => Number(deltas[stat] || 0) !== 0);
    if (!hasDelta) return;

    await this.getOrCreateProfile(guildId, userId);

    const setFields = { updatedAt: new Date() };
    for (const stat of STAT_KEYS) {
      const delta = Number(deltas[stat] || 0);
      setFields[`stats.${stat}`] = {
        $max: [0, { $min: [100, { $add: [{ $ifNull: [`$stats.${stat}`, 10] }, delta] }] }],
      };
    }

    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      [{ $set: setFields }]
    );

    this.#leaderboardCache.clear();
    this.#statLogger?.record(guildId, userId, deltas, source);
  }

  async getLeaderboard(guildId, category = 'average', limit = 10) {
    const validCategories = ['average', ...STAT_KEYS];
    const safeCategory = validCategories.includes(category) ? category : 'average';
    const cacheKey = `${guildId}:${safeCategory}:${limit}`;

    const cached = this.#leaderboardCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const col = this.#db.collection('profiles');
    const sortField = safeCategory === 'average' ? 'averageScore' : `stats.${safeCategory}`;

    const pipeline = [
      { $match: { guildId } },
      {
        $addFields: {
          averageScore: {
            $round: [
              {
                $avg: [
                  { $ifNull: ['$stats.anger', 10] },
                  { $ifNull: ['$stats.kindness', 10] },
                  { $ifNull: ['$stats.charm', 10] },
                  { $ifNull: ['$stats.intellect', 10] },
                  { $ifNull: ['$stats.joy', 10] },
                ],
              },
              1,
            ],
          },
        },
      },
      {
        $sort: { [sortField]: -1, messagesScored: -1, agentNumber: 1, }, }, {$limit: limit },
      {
        $project: {
          _id: 0,
          userId: 1,
          agentNumber: 1,
          stats: 1,
          averageScore: 1,
          messagesScored: 1,
        },
      },
    ];

    const topEntries = await col.aggregate(pipeline).toArray();

    this.#leaderboardCache.set(cacheKey, {
      data: topEntries,
      expiresAt: Date.now() + 30_000,
    });

    return topEntries;
  }

  async getUserRank(guildId, userId, category = 'average') {
    const profile = await this.getOrCreateProfile(guildId, userId);
    const s = profile.stats;
    const avg = Number(
      (((s.anger ?? 10) + (s.kindness ?? 10) + (s.charm ?? 10) + (s.intellect ?? 10) + (s.joy ?? 10)) / 5).toFixed(1)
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
                      { $ifNull: ['$stats.anger', 10] },
                      { $ifNull: ['$stats.kindness', 10] },
                      { $ifNull: ['$stats.charm', 10] },
                      { $ifNull: ['$stats.intellect', 10] },
                      { $ifNull: ['$stats.joy', 10] },
                    ],
                  },
                  1,
                ],
              },
            },
          },
          { $match: { averageScore: {$gt: avg } } },
          { $count: 'count' },
        ])
        .toArray();

      return { rank: (higherCount[0]?.count ?? 0) + 1, score: avg };
    }

    const userVal = s[category] ?? 10;
    const higherCount = await col.countDocuments({
      guildId,
      [`stats.${category}`]: { $gt: userVal },
    });

    return { rank: higherCount + 1, score: userVal };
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

    for (const item of batch) {
      await this.getOrCreateProfile(item.guildId, item.userId);
    }

    const ops = batch.map((item) => ({
      updateOne: {
        filter: { guildId: item.guildId, userId: item.userId },
        update: [
          {
            $set: {
              'stats.anger': { $max: [0, { $min: [100, {$add: [{ $ifNull: ['$stats.anger', 10] }, item.anger] }] }] },
              'stats.kindness': { $max: [0, { $min: [100, {$add: [{ $ifNull: ['$stats.kindness', 10] }, item.kindness] }] }] },
              'stats.charm': { $max: [0, { $min: [100, {$add: [{ $ifNull: ['$stats.charm', 10] }, item.charm] }] }] },
              'stats.intellect': { $max: [0, { $min: [100, {$add: [{ $ifNull: ['$stats.intellect', 10] }, item.intellect] }] }] },
              'stats.joy': { $max: [0, { $min: [100, {$add: [{ $ifNull: ['$stats.joy', 10] }, item.joy] }] }] },
              messagesScored: { $add: [{ $ifNull: ['$messagesScored', 0] }, item.messagesScored] },
              lastFlushBatchId: batchId,
              updatedAt: new Date(),
            },
          },
        ],
      },
    }));

    await this.#db.collection('profiles').bulkWrite(ops, { ordered: false }).catch((err) => {
      console.error('[ProfileService] Bulk stat write failed:', err);
    });
  }

  destroy() {
    clearInterval(this.#flushInterval);
  }
}