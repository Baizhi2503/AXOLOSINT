import { Events } from 'discord.js';
import { BaseModule } from '../../core/module.js';
import { ProfileService } from './profileService.js';
import { StatAnalyzerPool } from './statQueue.js';
import { ProfileCommand } from './profileCmd.js';
import { StatLogger } from './statLogger.js';

export default class ProfileModule extends BaseModule {
  #profileService;
  #analyzerPool;
  #statLogger;

  constructor({ db }) {
    super('Profile');
    this.#statLogger = new StatLogger();
    this.#profileService = new ProfileService(db, this.#statLogger);
    this.#analyzerPool = new StatAnalyzerPool(this.#profileService, 2);
    this.commands.push(new ProfileCommand(this.#profileService));
  }

  registerEvents(client) {
    this.#statLogger.attachClient(client);
    client.profileService = this.#profileService;
    client.on(Events.MessageCreate, (message) => {
      this.#analyzerPool.enqueueMessage(message);
    });
  }
}