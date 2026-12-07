import { Events } from 'discord.js';
import { BaseModule } from '../../../core/module.js';
import { ProfileService } from '../../RPG/Profile/profileService.js';
import { ChestService } from './chestService.js';
import { ChestCommand } from './chestCmd.js';

export default class ChestModule extends BaseModule {
  #chestService;

  constructor({ db, profileService = null }) {
    super('Chest');
    const sharedProfile = profileService || new ProfileService(db);
    this.#chestService = new ChestService(db, sharedProfile);
    this.commands.push(new ChestCommand(this.#chestService));
  }

  async init() {
    await this.#chestService.ensureIndexes();
  }

  registerEvents(client) {
    this.#chestService.attachClient(client);
    client.chestService = this.#chestService;
    client.on(Events.MessageCreate, (message) => {
      this.#chestService.onMessage(message);
    });
  }
}