import { Events } from 'discord.js';
import { BaseModule } from '../../core/module.js';
import { ActionCommand } from './actionCmd.js';

export default class ModerationModule extends BaseModule {
  #actionCmd;

  constructor(db) {
    super('Moderation');
    this.#actionCmd = new ActionCommand(db);
    this.commands.push(this.#actionCmd);
  }

  registerEvents(client) {
    client.once(Events.ClientReady, () => {
      this.#actionCmd.restoreScheduledMutes(client);
    });
  }
}