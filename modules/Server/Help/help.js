import { BaseModule } from '../../../core/module.js';
import { HelpCommand } from './helpCmd.js';
import { BotHealthCommand } from './botHealthCmd.js';

export default class HelpModule extends BaseModule {
  constructor() {
    super('Help');
    this.commands.push(new HelpCommand(), new BotHealthCommand());
  }
}