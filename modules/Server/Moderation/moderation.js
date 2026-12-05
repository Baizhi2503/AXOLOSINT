import { Events } from 'discord.js';
import { BaseModule } from '../../../core/module.js';
import { ActionCommand } from './actionCmd.js';
import { ModcallCommand } from './modcallCmd.js';

export default class ModerationModule extends BaseModule {
  #actionCmd;

  constructor({ db }) {
    super('Moderation');
    this.#actionCmd = new ActionCommand(db);
    this.commands.push(
      this.#actionCmd,
      new ModcallCommand()
    );
  }

  registerEvents(client) {
    client.moderationAction = this.#actionCmd;
    client.once(Events.ClientReady, () => {
      this.#actionCmd.restoreScheduledMutes(client);
      this.#actionCmd.restoreScheduledBlinds(client);
    });
  }
}