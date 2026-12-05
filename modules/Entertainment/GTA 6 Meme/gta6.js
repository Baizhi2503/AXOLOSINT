import { BaseModule } from '../../../core/module.js';
import { MissionCommand } from './missionCmd.js';

export default class Gta6Module extends BaseModule {
  constructor() {
    super('GTA 6 Meme');
    this.commands.push(new MissionCommand());
  }
}