import { Events } from 'discord.js';
import { BaseModule } from '../../../core/module.js';
import { ProfileService } from '../Profile/profileService.js';
import { LevelService } from './levelService.js';
import { LevelCommand } from './levelCmd.js';

export default class LevelModule extends BaseModule {
  #levelService;

  constructor({ db, profileService = null }) {
    super('Level');
    const sharedProfile = profileService || new ProfileService(db);
    this.#levelService = new LevelService(db, sharedProfile);
    this.commands.push(new LevelCommand(sharedProfile));
  }

  registerEvents(client) {
    client.on(Events.MessageCreate, (message) => {
      this.#levelService.handleMessageXp(message);
    });
  }
}