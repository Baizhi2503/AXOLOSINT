import { Events } from 'discord.js';
import { BaseModule } from '../../../core/module.js';
import { ProfileService } from './profileService.js';
import { StatAnalyzerPool } from './statQueue.js';
import { ProfileCommand } from './profileCmd.js';
import { StatsCommand } from './statsCmd.js';
import { StatLogger } from './statLogger.js';

export default class ProfileModule extends BaseModule {
  #profileService;
  #analyzerPool;
  #statLogger;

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
      client.on(Events.MessageCreate, (message) => {
      this.#analyzerPool.enqueueMessage(message);
    });
  }
}