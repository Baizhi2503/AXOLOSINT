import crypto from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';
import { formatAXPlain } from '../../../core/emojis.js';
import { round1 } from '../../RPG/Profile/profileService.js';
import { MAX_LEVEL, xpRequiredForLevel } from '../../RPG/Level/levelConfig.js';
import { buildChallengeForFlag, computeFlagVerifier, verifyFlagSubmission } from './chestCiphers.js';
import { FlagGenerator } from './flagGenerator.js';

const SPAWN_EVERY_MESSAGES = 14;
const SPAWN_COOLDOWN_MS = 2 * 60 * 1000;
const CHEST_LIFETIME_MS = 10 * 60 * 1000;

const GRADE_META = {
  F: { label: 'Grade F • Easy', color: 0x4fdc7b },
  D: { label: 'Grade D • Moderate', color: 0x33c6ff },
  C: { label: 'Grade C • Tricky', color: 0xffb21f },
  B: { label: 'Grade B • Hard', color: 0xff7b29 },
  A: { label: 'Grade A • Super Hard', color: 0xff4f9e },
};

export class ChestService {
  #db;
  #profileService;
  #flagGenerator = new FlagGenerator();
  #channelCounters = new Map();
  #channelLastSpawn = new Map();
  #client = null;

  constructor(db, profileService) {
    this.#db = db;
    this.#profileService = profileService;
  }

  attachClient(client) {
    this.#client = client;
  }

  async ensureIndexes() {
    await this.#db
      .collection('active_chests')
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.#db
      .collection('active_chests')
      .createIndex({ channelId: 1, claimed: 1 });
  }

  #isAllowedChannel(channelId) {
    const configured = process.env.CHEST_CHANNEL_ID?.trim();
    if (!configured) return true;
    return configured === channelId;
  }

  async onMessage(message) {
    if (!message.guildId || message.author.bot) return;
    if (!message.channel?.isTextBased()) return;
    if (!this.#isAllowedChannel(message.channelId)) return;

    const content = message.content?.trim() || '';
    if (!content) return;

    // 1. Check if the message contains a valid AXO-{...} flag for an active chest in this channel
    if (/AXO-\{[A-Z0-9_]+\}/i.test(content)) {
      const active = await this.#db.collection('active_chests').findOne({
        channelId: message.channelId,
        claimed: false,
        expiresAt: { $gt: new Date() },
      });

      if (active && verifyFlagSubmission(content, active.verifier)) {
        const outcome = await this.claimChest(active.chestId, message.author, content, message.channel);
        if (outcome.ok) return;
      }
    }

    // 2. Lightweight in-memory counter & cooldown (zero DB queries on normal messages)
    const now = Date.now();
    const lastSpawn = this.#channelLastSpawn.get(message.channelId) || 0;
    if (now - lastSpawn < SPAWN_COOLDOWN_MS) return;

    const count = (this.#channelCounters.get(message.channelId) || 0) + 1;
    this.#channelCounters.set(message.channelId, count);
    if (count < SPAWN_EVERY_MESSAGES) return;

    this.#channelCounters.set(message.channelId, 0);
    this.#channelLastSpawn.set(message.channelId, now);

    await this.spawnChest(message.channel, message.guildId).catch((err) => {
      console.error('[ChestService] Failed spawning chest:', err);
    });
  }

  async spawnChest(channel, guildId) {
    const existing = await this.#db.collection('active_chests').findOne({
      channelId: channel.id,
      claimed: false,
      expiresAt: { $gt: new Date() },
    });
    if (existing) return existing;

    const flag = await this.#flagGenerator.nextFlag();
    const verifier = computeFlagVerifier(flag);
    const challenge = buildChallengeForFlag(flag);
    const chestId = crypto.randomBytes(5).toString('hex');

    const axReward = crypto.randomInt(1000, 3501);
    const xpReward = crypto.randomInt(75, 401);
    const intellectReward = round1((crypto.randomInt(10, 41)) / 10);
    const expiresAt = new Date(Date.now() + CHEST_LIFETIME_MS);

    const record = {
      _id: chestId,
      chestId,
      guildId,
      channelId: channel.id,
      messageId: null,
      verifier,
      grade: challenge.grade,
      difficultyLabel: challenge.difficultyLabel,
      cipherName: challenge.cipherName,
      hint: challenge.hint,
      payload: challenge.payload,
      rewards: {
        ax: axReward,
        xp: xpReward,
        intellect: intellectReward,
      },
      claimed: false,
      claimedBy: null,
      createdAt: new Date(),
      expiresAt,
    };

    await this.#db.collection('active_chests').insertOne(record);

    const meta = GRADE_META[challenge.grade] || GRADE_META.F;
    const safePayload = String(challenge.payload).replace(/```/g, '`\u200b``');

    const embed = new BaseEmbed({
      title: `🧰 Encrypted Chest Spawned • ${meta.label}`,
      description: [
        `An encrypted cache appeared in <#${channel.id}>! Use \`/decode\` to peel the layers and recover the \`AXO-{...}\` flag.`,
        `**Cipher / Stage:** \`${challenge.cipherName}\``,
        `**Payload:**\n\`\`\`\n${safePayload}\n\`\`\``,
        `**Bounty:** **${formatAXPlain(axReward)}** • **+${xpReward} XP** • **+${intellectReward.toFixed(1)} INTELLECT**`,
        `**Expires:** <t:${Math.floor(expiresAt.getTime() / 1000)}:R>`,
      ].join('\n'),
      color: meta.color,
      footer: 'AXOLOSINT • Submit via modal or type AXO-{...} in chat',
    }).build();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`chest:unlock:${chestId}`)
        .setLabel('Unlock Chest')
        .setEmoji('🔓')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`chest:hint:${chestId}`)
        .setLabel('Hint')
        .setEmoji('💡')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`chest:copy:${chestId}`)
        .setLabel('Copy Cipher')
        .setEmoji('📋')
        .setStyle(ButtonStyle.Secondary)
    );

    const sent = await channel.send({
      ...embed,
      components: [row],
      allowedMentions: { parse: [] },
    });

    await this.#db
      .collection('active_chests')
      .updateOne({ _id: chestId }, { $set: { messageId: sent.id } })
      .catch(() => {});

    return record;
  }

  async getChest(chestId) {
    if (!chestId) return null;
    return this.#db.collection('active_chests').findOne({ _id: chestId });
  }

  async #grantXp(guildId, userId, xpAmount) {
    const profile = await this.#profileService.getOrCreateProfile(guildId, userId);
    if (profile.level >= MAX_LEVEL) {
      return { level: profile.level, xp: profile.xp, leveledUp: false };
    }

    let currentXp = profile.xp + Math.max(0, Math.floor(Number(xpAmount || 0)));
    let currentLevel = profile.level;
    let leveledUp = false;

    while (currentLevel < MAX_LEVEL && currentXp >= xpRequiredForLevel(currentLevel)) {
      currentXp -= xpRequiredForLevel(currentLevel);
      currentLevel += 1;
      leveledUp = true;
    }

    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      { $set: { xp: currentXp, level: currentLevel, updatedAt: new Date() } }
    );

    return { level: currentLevel, xp: currentXp, leveledUp };
  }

  async claimChest(chestId, solverUser, submittedAnswer, targetChannel = null) {
    const claimedDoc = await this.#db.collection('active_chests').findOneAndUpdate(
      { _id: chestId, claimed: false, expiresAt: { $gt: new Date() } },
      {
        $set: {
          claimed: true,
          claimedBy: solverUser.id,
          claimedAt: new Date(),
        },
      },
      { returnDocument: 'after' }
    );

    const doc = claimedDoc && 'value' in claimedDoc ? claimedDoc.value : claimedDoc;
    if (!doc) {
      return { ok: false, reason: 'This chest has already been claimed or has expired.' };
    }

    if (!verifyFlagSubmission(submittedAnswer, doc.verifier)) {
      // Release lock if submitted via modal with wrong guess
      await this.#db.collection('active_chests').updateOne(
        { _id: chestId, claimedBy: solverUser.id },
        { $set: { claimed: false }, $unset: { claimedBy: '', claimedAt: '' } }
      );
      return { ok: false, reason: 'Incorrect flag. Double-check your decoded `AXO-{...}` output!' };
    }

    const { ax, xp, intellect } = doc.rewards;

    await this.#profileService.addCurrency(doc.guildId, solverUser.id, ax, true);
    const xpResult = await this.#grantXp(doc.guildId, solverUser.id, xp);
    await this.#profileService.adjustStats(
      doc.guildId,
      solverUser.id,
      { intellect },
      `Solved ${doc.difficultyLabel} Chest (${doc.cipherName})`
    );

    const channel =
      targetChannel ||
      (this.#client
        ? await this.#client.channels.fetch(doc.channelId).catch(() => null)
        : null);

    if (channel?.isTextBased() && doc.messageId) {
      const chestMsg = await channel.messages.fetch(doc.messageId).catch(() => null);
      if (chestMsg) {
        const solvedEmbed = new BaseEmbed({
          title: `🔐 Chest Unlocked • ${GRADE_META[doc.grade]?.label || doc.grade}`,
          description: [
            `Unlocked by <@${solverUser.id}> using \`${doc.cipherName}\`!`,
            `**Rewards Claimed:** **${formatAXPlain(ax)}** • **+${xp} XP** • **+${intellect.toFixed(1)} INTELLECT**`,
          ].join('\n'),
          color: 0x00e5a0,
          footer: 'AXOLOSINT • Chest Claimed',
        }).build();

        await chestMsg
          .edit({
            ...solvedEmbed,
            components: [],
            allowedMentions: { users: [solverUser.id] },
          })
          .catch(() => {});
      }
    }

    return {
      ok: true,
      ax,
      xp,
      intellect,
      leveledUp: xpResult.leveledUp,
      level: xpResult.level,
      cipherName: doc.cipherName,
    };
  }
}