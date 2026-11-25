import { BaseModule } from '../../core/module.js';
import { ReconCommand } from './reconCmd.js';

export default class SecurityModule extends BaseModule {
  constructor(db, bridge) {
    super('Security');
    this.commands.push(new ReconCommand(bridge));
  }
}