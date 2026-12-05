import { BaseEmbed } from '../../../core/embed.js';
import { EMOJIS, formatAX } from '../../../core/emojis.js';

const BONUSES = [
  { key: 'daily', label: 'Daily Check-In', intervalMs: 24 * 60 * 60 * 1000, reward: 50 },
  { key: 'weekly', label: 'Weekly Streak', intervalMs: 7 * 24 * 60 * 60 * 1000, reward: 250 },
  { key: 'monthly', label: 'Monthly Loyalty', intervalMs: 30 * 24 * 60 * 60 * 1000, reward: 1000 },
];

export class LoginBonusService {
  #db;
  #profileService;
  #recentChecks = new Map();

  constructor(db, profileService) {
    this.#db = db;
    this.#profileService = profileService;
  }

  async checkAndClaim(message) {
    if (!message.guildId || message.author.bot) return;

    const userKey = `${message.guildId}:${message.author.id}`;
    const now = Date.now();
    if ((this.#recentChecks.get(userKey) || 0) + 60_000 > now) return;
    this.#recentChecks.set(userKey, now);
    if (this.#recentChecks.size > 2000) {
      for (const [k, ts] of this.#recentChecks) {
        if (now - ts >= 60_000) this.#recentChecks.delete(k);
      }
    }

    const profile = await this.#profileService.getOrCreateProfile(message.guildId, message.author.id);
    const loginBonuses = profile.loginBonuses || {};

    const claimed = [];
    const updates = {};
    let totalReward = 0;

    for (const tier of BONUSES) {
      const lastClaim = Number(loginBonuses[tier.key] || 0);
      if (now - lastClaim >= tier.intervalMs) {
        claimed.push(tier);
        updates[`loginBonuses.${tier.key}`] = now;
        totalReward += tier.reward;
      }
    }

    if (claimed.length === 0) return;

    await this.#db.collection('profiles').updateOne(
      { guildId: message.guildId, userId: message.author.id },
      { $set: updates }
    );

    const updatedProfile = await this.#profileService.addCurrency(
      message.guildId,
      message.author.id,
      totalReward,
      true
    );

    const lines = claimed.map((c) => `• **${c.label}:** +${formatAX(c.reward)}`);
    const embed = new BaseEmbed({
      title: `${EMOJIS.currency} Login Bonus Claimed!`,
      description: [
        `Welcome back <@${message.author.id}>! Your activity triggered automatic login rewards:`,
        lines.join('\n'),
        `**New Wallet Balance:** ${formatAX(updatedProfile?.wallet ?? totalReward)}`,
      ].join('\n\n'),
      color: 0xffd166,
      footer: 'AXOLOSINT • Daily • Weekly • Monthly Rewards',
    }).build();

    await message.channel
      .send({
        content: `<@${message.author.id}>`,
        ...embed,
        allowedMentions: { users: [message.author.id] },
      })
      .catch(() => {});
  }
}