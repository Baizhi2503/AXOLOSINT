import { Events } from 'discord.js';
import { BaseModule } from '../../core/module.js';
import { ProfileService } from './profileService.js';
import { StatAnalyzerPool } from './statQueue.js';
import { ProfileCommand } from './profileCmd.js';

export default class ProfileModule extends BaseModule {
  #profileService;
  #analyzerPool;

  constructor({ db }) {
    super('Profile');
    this.#profileService = new ProfileService(db);
    this.#analyzerPool = new StatAnalyzerPool(this.#profileService, 2);
    this.commands.push(new ProfileCommand(this.#profileService));
  }

  registerEvents(client) {
    client.profileService = this.#profileService;
    client.on(Events.MessageCreate, (message) => {
      this.#analyzerPool.enqueueMessage(message);
    });
  }
}