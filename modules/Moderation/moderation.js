import { Events } from 'discord.js';
import { BaseModule } from '../../core/module.js';
import { ActionCommand } from './actionCmd.js';
import { ModcallCommand } from './modcallCmd.js';

export default class ModerationModule extends BaseModule {
  #actionCmd;

  constructor({ privateDb }) {
    super('Moderation');
    this.#actionCmd = new ActionCommand(privateDb);
    this.commands.push(
      this.#actionCmd,
      new ModcallCommand()
    );
  }

  registerEvents(client) {
    client.once(Events.ClientReady, () => {
      this.#actionCmd.restoreScheduledMutes(client);
    });
  }
}