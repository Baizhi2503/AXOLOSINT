import { Events } from 'discord.js';
import { BaseModule } from '../../core/module.js';
import { ProfileService } from '../Profile/profileService.js';
import { LevelService } from './levelService.js';
import { LevelCommand } from './levelCmd.js';

export default class LevelModule extends BaseModule {
  #levelService;

  constructor({ db }) {
    super('Level');
    const profileService = new ProfileService(db);
    this.#levelService = new LevelService(db, profileService);
    this.commands.push(new LevelCommand(profileService));
  }

  registerEvents(client) {
    client.on(Events.MessageCreate, (message) => {
      this.#levelService.handleMessageXp(message);
    });
  }
}