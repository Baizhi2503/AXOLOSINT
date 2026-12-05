import { Events } from 'discord.js';
import { BaseModule } from '../../../core/module.js';
import { ProfileService } from '../Profile/profileService.js';
import { DeathService } from './deathService.js';
import { ReviveCommand } from './reviveCmd.js';

export default class DeathModule extends BaseModule {
  #deathService;

  constructor({ db, profileService = null }) {
    super('Death');
    const sharedProfile = profileService || new ProfileService(db);
    this.#deathService = new DeathService(db, sharedProfile);
    this.commands.push(new ReviveCommand(db, this.#deathService));
  }

  registerEvents(client) {
    this.#deathService.attachClient(client);
    client.deathService = this.#deathService;
    client.once(Events.ClientReady, () => {
      this.#deathService.restorePendingRevives(client);
    });
  }
}