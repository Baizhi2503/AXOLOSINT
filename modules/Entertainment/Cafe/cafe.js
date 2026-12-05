import { BaseModule } from '../../../core/module.js';
import { CafeCommand } from './cafeCmd.js';

export default class CafeModule extends BaseModule {
  constructor() {
    super('Cafe');
    this.commands.push(new CafeCommand());
  }
}