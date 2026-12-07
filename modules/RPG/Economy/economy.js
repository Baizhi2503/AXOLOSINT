import { Events } from 'discord.js';
import { BaseModule } from '../../../core/module.js';
import { ProfileService } from '../Profile/profileService.js';
import { LoginBonusService } from './loginBonusService.js';
import { StockService } from './stockService.js';
import { StocksCommand } from './stocksCmd.js';
import { MarketService } from './marketService.js';
import { MarketIndexService } from './marketIndexService.js';
import { MarketCommand, InventoryCommand } from './marketCmd.js';
import { WalletCommand } from './walletCmd.js';

export default class EconomyModule extends BaseModule {
  #loginBonusService;
  #stockService;

  constructor({ db, profileService = null }) {
    super('Economy');
    const sharedProfile = profileService || new ProfileService(db);
    this.#loginBonusService = new LoginBonusService(db, sharedProfile);
    const marketService = new MarketService(db, sharedProfile);
    const marketIndexService = new MarketIndexService(db);
    this.#stockService = new StockService(db, sharedProfile, undefined, marketIndexService);

    this.commands.push(
      new StocksCommand(this.#stockService, sharedProfile, marketIndexService),
      new MarketCommand(marketService, sharedProfile),
      new InventoryCommand(marketService, sharedProfile),
      new WalletCommand(sharedProfile, this.#stockService)
    );
  }

  async init() {
    await this.#stockService.init();
  }

  registerEvents(client) {
    this.#stockService.startMarketTicker(client);
    client.on(Events.MessageCreate, (message) => {
      this.#loginBonusService.checkAndClaim(message);
    });
  }

  async shutdown() {
    this.#stockService.stopMarketTicker();
  }
}
