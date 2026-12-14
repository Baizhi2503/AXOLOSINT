import { Events } from 'discord.js';
import { BaseModule } from '../../../core/module.js';
import { ProfileService } from './profileService.js';
import { computeOperatorPerks } from './statPerks.js';
import { StatAnalyzerPool } from './statQueue.js';
import { ProfileCommand } from './profileCmd.js';
import { StatsCommand } from './statsCmd.js';
import { StatLogger } from './statLogger.js';

export default class ProfileModule extends BaseModule {
  #profileService;
  #analyzerPool;
  #statLogger;
  #hoardCooldowns = new Map();

  constructor({ db, profileService = null, statLogger = null }) {
    super('Profile');
    this.#statLogger = statLogger || new StatLogger();
    this.#profileService = profileService || new ProfileService(db, this.#statLogger);
    this.#analyzerPool = new StatAnalyzerPool(this.#profileService, 2);
    this.commands.push(
      new ProfileCommand(this.#profileService),
      new StatsCommand(this.#profileService)
    );
  }

  async #syncMemberTag(guild, member) {
    const tagRoleId = process.env.SERVER_TAG_ROLE_ID?.trim();
    if (!tagRoleId || !member || member.user.bot) return;

    const pg = member.user.primaryGuild;
    const hasAdoptedTag = Boolean(pg?.identityEnabled && pg?.identityGuildId === guild.id);
    const hasRole = member.roles.cache.has(tagRoleId);

    if (hasAdoptedTag) {
      if (!hasRole) {
        await member.roles.add(tagRoleId, 'Adopted AXOLOSINT server tag').catch(() => {});
      }
      await this.#profileService.getOrCreateProfile(guild.id, member.id);
      await this.#profileService.markTagAdopted(guild.id, member.id);
    } else if (hasRole) {
      await member.roles.remove(tagRoleId, 'Removed AXOLOSINT server tag').catch(() => {});
      await this.#profileService.clearTagAdopted(guild.id, member.id);
    }
  }

  async #syncAllServerTags(client) {
    const guildId = process.env.GUILD_ID?.trim();
    const tagRoleId = process.env.SERVER_TAG_ROLE_ID?.trim();
    if (!guildId || !tagRoleId) return;

    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return;

    const members = await guild.members.fetch().catch(() => null);
    if (!members) return;

    for (const member of members.values()) {
      await this.#syncMemberTag(guild, member);
    }
  }

  registerEvents(client) {
      this.#statLogger.attachClient(client);
      this.#profileService.attachClient(client);
      this.#analyzerPool.attachClient(client);
      client.profileService = this.#profileService;

      client.once(Events.ClientReady, () => {
        this.#syncAllServerTags(client).catch(() => {});
        setInterval(() => this.#syncAllServerTags(client).catch(() => {}), 15 * 60 * 1000);
      });

      client.on(Events.UserUpdate, async (_oldUser, newUser) => {
        const guildId = process.env.GUILD_ID?.trim();
        if (!guildId || newUser.bot) return;
        const guild = await client.guilds.fetch(guildId).catch(() => null);
        if (!guild) return;
        const member = await guild.members.fetch(newUser.id).catch(() => null);
        if (member) await this.#syncMemberTag(guild, member);
      });

      client.on(Events.MessageCreate, async (message) => {
      this.#analyzerPool.enqueueMessage(message);

      if (!message.guildId || message.author.bot || !message.member) return;
      const { topRoleCount } = computeOperatorPerks(null, message.member);
      if (topRoleCount >= 3) {
        const cdKey = `${message.guildId}:${message.author.id}`;
        const now = Date.now();
        const last = this.#hoardCooldowns.get(cdKey) || 0;
        if (now - last < 30_000) {
          await message.delete().catch(() => {});
          return;
        }
        this.#hoardCooldowns.set(cdKey, now);
      }
      if (topRoleCount >= 2) {
        const res = await this.#profileService.spendCurrency(message.guildId, message.author.id, 1000).catch(() => null);
        if (res && !res.ok) {
          const prof = await this.#profileService.getOrCreateProfile(message.guildId, message.author.id).catch(() => null);
          if (prof && prof.wallet > 0) {
            await this.#profileService.spendCurrency(message.guildId, message.author.id, prof.wallet).catch(() => {});
          }
        }
      }
    });
  }
}