import { BaseModule } from '../../../core/module.js';
import { AnnouncementCommand } from './announcementCmd.js';
import { AdminCommand } from './adminCmd.js';
import { CustomRoleCommand } from './customRoleCmd.js';

export default class UtilityModule extends BaseModule {
  constructor({ db }) {
    super('Utility');
    this.commands.push(
      new AnnouncementCommand(),
      new AdminCommand(db),
      new CustomRoleCommand(db)
    );
  }
}