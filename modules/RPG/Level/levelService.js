import { BaseEmbed } from '../../../core/embed.js';
import { EMOJIS, formatAX, formatAXPlain } from '../../../core/emojis.js';
import { computeOperatorPerks } from '../Profile/statPerks.js';
import { LEVEL_MILESTONES, MAX_LEVEL, getMilestoneForLevel, xpRequiredForLevel } from './levelConfig.js';

const CHAT_XP_COOLDOWN_MS = 20_000;

export class LevelService {
  #db;
  #profileService;
  #xpCooldowns = new Map();
  #syncedRolesOnce = new Set();

  constructor(db, profileService) {
    this.#db = db;
    this.#profileService = profileService;
  }

  async syncMilestoneRoles(guild, userId, level) {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) return null;

    const botMember = guild.members.me;
    const currentMilestone = getMilestoneForLevel(level);
    const targetRoleId = process.env[currentMilestone.envKey]?.trim();

    const allMilestoneRoleIds = LEVEL_MILESTONES.map((m) => process.env[m.envKey]?.trim()).filter(Boolean);
    const rolesToRemove = allMilestoneRoleIds.filter(
      (rId) => rId !== targetRoleId && member.roles.cache.has(rId)
    );

    if (rolesToRemove.length > 0) {
      await member.roles.remove(rolesToRemove, `Replaced lower level role with ${currentMilestone.title}`).catch(() => {});
    }

    if (targetRoleId && !member.roles.cache.has(targetRoleId)) {
      const targetRole =
        guild.roles.cache.get(targetRoleId) ||
        (await guild.roles.fetch(targetRoleId).catch(() => null));
      if (targetRole && targetRole.position < botMember.roles.highest.position) {
        await member.roles.add(targetRoleId, `Reached Level ${level} (${currentMilestone.title})`).catch(() => {});
      }
    }

    return currentMilestone;
  }

  async handleMessageXp(message) {
    if (!message.guildId || message.author.bot) return;
    const content = message.content?.trim();
    if (!content || content.length < 2) return;

    const key = `${message.guildId}:${message.author.id}`;
    const profile = await this.#profileService.getOrCreateProfile(message.guildId, message.author.id);

    if (!this.#syncedRolesOnce.has(key)) {
      this.#syncedRolesOnce.add(key);
      await this.syncMilestoneRoles(message.guild, message.author.id, profile.level);
    }

    const now = Date.now();
    const last = this.#xpCooldowns.get(key) || 0;
    if (now - last < CHAT_XP_COOLDOWN_MS) return;

    this.#xpCooldowns.set(key, now);
    if (this.#xpCooldowns.size > 2000) {
      for (const [k, ts] of this.#xpCooldowns) {
        if (now - ts >= CHAT_XP_COOLDOWN_MS) this.#xpCooldowns.delete(k);
      }
    }

    if (profile.level >= MAX_LEVEL) return;

    const xpMult = this.#profileService.getActiveMultiplier(profile, 'chat_xp');
    if (xpMult <= 0) return;

    const perks = computeOperatorPerks(profile, message.member);
    const baseXp = Math.floor(Math.random() * 11) + 15;
    const gainedXp = Math.max(1, Math.round(baseXp * xpMult * perks.rpgMultiplier));

    let currentXp = profile.xp + gainedXp;
    let currentLevel = profile.level;
    let leveledUp = false;

    while (currentLevel < MAX_LEVEL && currentXp >= xpRequiredForLevel(currentLevel)) {
      currentXp -= xpRequiredForLevel(currentLevel);
      currentLevel += 1;
      leveledUp = true;
    }

    await this.#db.collection('profiles').updateOne(
      { guildId: message.guildId, userId: message.author.id },
      {
        $set: {
          xp: currentXp,
          level: currentLevel,
          updatedAt: new Date(),
        },
      }
    );

    if (!leveledUp) return;

    const coinReward = Math.round(currentLevel * 35 * perks.rpgMultiplier);
    await this.#profileService.addCurrency(message.guildId, message.author.id, coinReward, true);
    const statBoosts = await this.#profileService.grantRandomLevelStats(message.guildId, message.author.id);
    const milestone = await this.syncMilestoneRoles(message.guild, message.author.id, currentLevel);

    const rankTitle = milestone?.title || 'Operator';
    const statLines = Object.entries(statBoosts)
      .map(([stat, val]) => `• **${stat.toUpperCase()}** \`+${val.toFixed(1)}\``)
      .join('\n');

    const nextXpText =
      currentLevel >= MAX_LEVEL
        ? 'Maximum Level Reached!'
        : `Next Level: ${xpRequiredForLevel(currentLevel).toLocaleString()} XP required`;

    const lvlEmbed = new BaseEmbed({
      title: `${EMOJIS.level} LEVEL UP • ${message.member?.displayName || message.author.username}`,
      description: [
        `Congratulations <@${message.author.id}>! You advanced to **Level ${currentLevel}** (**${rankTitle}**).`,
        `**Level-Up Bonus:** ${formatAX(coinReward)}`,
        `**Stat Growth:**\n${statLines}`,
      ].join('\n\n'),
      color: 0x00e5a0,
      footer: nextXpText,
    }).build();

    const levelChannelId = process.env.LEVEL_CHANNEL_ID?.trim();
    const targetChannel = levelChannelId
      ? message.guild.channels.cache.get(levelChannelId) ||
        (await message.guild.channels.fetch(levelChannelId).catch(() => null)) ||
        message.channel
      : message.channel;

    if (!targetChannel?.isTextBased()) return;

    try {
      await targetChannel.send({
        content: `🎉 <@${message.author.id}> leveled up to **Level ${currentLevel}**!`,
        ...lvlEmbed,
        allowedMentions: { users: [message.author.id] },
      });
    } catch {
      const compactStats = Object.entries(statBoosts)
        .map(([stat, val]) => `${stat.toUpperCase()} +${val.toFixed(1)}`)
        .join(', ');

      await targetChannel
        .send({
          content: `🎉 <@${message.author.id}> leveled up to **Level ${currentLevel}** (**${rankTitle}**) and earned **${formatAXPlain(coinReward)}** + (${compactStats})!`,
          allowedMentions: { users: [message.author.id] },
        })
        .catch(() => {});
    }
  }
}