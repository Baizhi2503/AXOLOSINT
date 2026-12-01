import { Events, PermissionFlagsBits } from 'discord.js';

const TEN_MINUTES_MS = 10 * 60 * 1000;

export class SupportAutoKick {
  #db;
  #timers = new Map();

  constructor(db) {
    this.#db = db;
  }

  #getLockedSupportGuildId() {
    const supportGuildId = process.env.REFERRAL_SUPPORT_SERVER_ID?.trim();
    const mainGuildId = process.env.GUILD_ID?.trim();

    if (!supportGuildId) return null;
    if (mainGuildId && supportGuildId === mainGuildId) {
      console.error('[SupportAutoKick] REFERRAL_SUPPORT_SERVER_ID matches main GUILD_ID — auto-kick disabled for safety.');
      return null;
    }

    return supportGuildId;
  }

  #isStrictlySupportServer(guildId) {
    const lockedId = this.#getLockedSupportGuildId();
    const mainGuildId = process.env.GUILD_ID?.trim();
    return Boolean(lockedId && guildId === lockedId && guildId !== mainGuildId);
  }

  registerEvents(client) {
    if (!this.#getLockedSupportGuildId()) {
      console.warn('[SupportAutoKick] Missing or unsafe REFERRAL_SUPPORT_SERVER_ID — auto-kick inactive.');
      return;
    }

    client.on(Events.GuildMemberAdd, (member) => {
      if (member.user.bot) return;
      if (!this.#isStrictlySupportServer(member.guild.id)) return;

      this.#scheduleKick(client, member.guild.id, member.id, Date.now() + TEN_MINUTES_MS);
    });

    client.on(Events.GuildMemberRemove, (member) => {
      if (!this.#isStrictlySupportServer(member.guild.id)) return;
      this.#clearTimer(member.guild.id, member.id);
    });

    client.once(Events.ClientReady, () => {
      this.#restorePendingKicks(client);
    });
  }

  async #scheduleKick(client, guildId, userId, kickAtMs) {
    if (!this.#isStrictlySupportServer(guildId)) return;

    const key = `${guildId}:${userId}`;
    this.#clearTimer(guildId, userId);

    const kickAt = new Date(kickAtMs);
    await this.#db.collection('referral_support_kicks').updateOne(
      { _id: key },
      { $set: { guildId, userId, kickAt } },
      { upsert: true }
    );

    const delay = Math.max(0, kickAtMs - Date.now());
    const timer = setTimeout(() => {
      this.#executeKick(client, guildId, userId);
    }, delay);

    this.#timers.set(key, timer);
  }

  #clearTimer(guildId, userId) {
    const key = `${guildId}:${userId}`;
    const existing = this.#timers.get(key);
    if (existing) {
      clearTimeout(existing);
      this.#timers.delete(key);
    }
    this.#db.collection('referral_support_kicks').deleteOne({ _id: key }).catch(() => {});
  }

  async #executeKick(client, guildId, userId) {
    const key = `${guildId}:${userId}`;
    this.#timers.delete(key);
    await this.#db.collection('referral_support_kicks').deleteOne({ _id: key }).catch(() => {});

    if (!this.#isStrictlySupportServer(guildId)) return;

    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild || !this.#isStrictlySupportServer(guild.id)) return;

    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member || member.user.bot) return;

    if (
      member.id === guild.ownerId ||
      member.permissions.has(PermissionFlagsBits.Administrator) ||
      member.permissions.has(PermissionFlagsBits.ManageGuild)
    ) {
      return;
    }

    if (!member.kickable) return;

    await member
      .kick('[AXO Referral Gatehouse] 10-minute session limit expired.')
      .catch((err) => {
        console.error(`[SupportAutoKick] Failed kicking ${userId} from support server:`, err);
      });
  }

  async #restorePendingKicks(client) {
    const lockedId = this.#getLockedSupportGuildId();
    if (!lockedId) return;

    const pending = await this.#db
      .collection('referral_support_kicks')
      .find({ guildId: lockedId })
      .toArray();

    for (const entry of pending) {
      if (!this.#isStrictlySupportServer(entry.guildId)) continue;
      const kickAtMs = new Date(entry.kickAt).getTime();

      if (kickAtMs <= Date.now()) {
        await this.#executeKick(client, entry.guildId, entry.userId);
      } else {
        const key = `${entry.guildId}:${entry.userId}`;
        const timer = setTimeout(() => {
          this.#executeKick(client, entry.guildId, entry.userId);
        }, kickAtMs - Date.now());
        this.#timers.set(key, timer);
      }
    }
  }
}