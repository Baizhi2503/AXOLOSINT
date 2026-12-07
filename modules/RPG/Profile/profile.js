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

  registerEvents(client) {
      this.#statLogger.attachClient(client);
      this.#profileService.attachClient(client);
      this.#analyzerPool.attachClient(client);
      client.profileService = this.#profileService;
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