import { BaseModule } from '../../core/module.js';
import { SetCommand } from './setCmd.js';
import { AnnouncementCommand } from './announcementCmd.js';
import { ManageCommand } from './manageCmd.js';

export default class UtilityModule extends BaseModule {
  constructor() {
    super('Utility');
    this.commands.push(
      new SetCommand(),
      new AnnouncementCommand(),
      new ManageCommand()
    );
  }
}