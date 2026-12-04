import { Events } from 'discord.js';
import { BaseModule } from '../../core/module.js';
import { ProfileService } from '../Profile/profileService.js';
import { LoginBonusService } from './loginBonusService.js';
import { StockService } from './stockService.js';
import { StocksCommand } from './stocksCmd.js';
import { MarketService } from './marketService.js';
import { MarketCommand, InventoryCommand } from './marketCmd.js';
import { WalletCommand } from './walletCmd.js';

export default class EconomyModule extends BaseModule {
  #loginBonusService;
  #stockService;

  constructor({ db }) {
    super('Economy');
    const profileService = new ProfileService(db);
    this.#loginBonusService = new LoginBonusService(db, profileService);
    this.#stockService = new StockService(db, profileService);
    const marketService = new MarketService(db, profileService);

    this.commands.push(
      new StocksCommand(this.#stockService, profileService),
      new MarketCommand(marketService, profileService),
      new InventoryCommand(marketService, profileService),
      new WalletCommand(profileService, this.#stockService)
    );
  }

  async init() {
    await this.#stockService.init();
  }

  registerEvents(client) {
    this.#stockService.startHourlyTicker(client);
    client.on(Events.MessageCreate, (message) => {
      this.#loginBonusService.checkAndClaim(message);
    });
  }
}