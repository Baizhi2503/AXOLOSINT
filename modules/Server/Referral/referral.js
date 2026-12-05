import { BaseModule } from '../../../core/module.js';
import { ReferralCommand } from './referralCmd.js';
import { SupportAutoKick } from './supportAutoKick.js';

export default class ReferralModule extends BaseModule {
  #autoKick;

  constructor({ db }) {
    super('Referral');
    this.#autoKick = new SupportAutoKick(db);
    this.commands.push(new ReferralCommand(db));
  }

  registerEvents(client) {
    this.#autoKick.registerEvents(client);
  }
}