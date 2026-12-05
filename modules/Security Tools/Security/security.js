import { BaseModule } from '../../../core/module.js';
import { ReconCommand } from './reconCmd.js';
import { ProbeCommand } from './probeCmd.js';
import { InspectCommand } from './inspectCmd.js';
import { DecodeCommand } from './decodeCmd.js';

export default class SecurityModule extends BaseModule {
  constructor(db, bridge) {
    super('Security');
    this.commands.push(
      new ReconCommand(bridge),
      new ProbeCommand(bridge),
      new InspectCommand(bridge),
      new DecodeCommand(bridge),
    );
  }
}