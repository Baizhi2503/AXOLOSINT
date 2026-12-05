import { BaseEmbed } from '../../../core/embed.js';
import { EMOJIS } from '../../../core/emojis.js';
import { round1 } from '../Profile/profileService.js';
import { STOCK_COMPANIES } from './economyData.js';
import { StockNewsRenderer } from './stockNewsRenderer.js';

const HOUR_MS = 60 * 60 * 1000;

export class StockService {
  #db;
  #profileService;
  #client = null;
  #tickTimer = null;

  constructor(db, profileService) {
    this.#db = db;
    this.#profileService = profileService;
  }

  async init() {
    const col = this.#db.collection('stocks');
    for (const comp of STOCK_COMPANIES) {
      await col.updateOne(
        { ticker: comp.ticker },
        {
          $setOnInsert: {
            ticker: comp.ticker,
            name: comp.name,
            price: comp.basePrice,
            prevPrice: comp.basePrice,
            changePct: 0,
            volatility: comp.volatility,
            updatedAt: new Date(),
          },
        },
        { upsert: true }
      );
    }
  }

  startHourlyTicker(client) {
    this.#client = client;
    if (this.#tickTimer) clearInterval(this.#tickTimer);
    this.#tickTimer = setInterval(() => this.runHourlyMarketTick(), HOUR_MS);
  }

  async getAllStocks() {
    const docs = await this.#db.collection('stocks').find({}).toArray();
    const orderMap = new Map(STOCK_COMPANIES.map((c, idx) => [c.ticker, idx]));
    return docs.sort((a, b) => (orderMap.get(a.ticker) ?? 99) - (orderMap.get(b.ticker) ?? 99));
  }

  findStockByQuery(stocks, rawQuery) {
    const q = rawQuery.trim().toUpperCase();
    return (
      stocks.find((s) => s.ticker.toUpperCase() === q) ||
      stocks.find((s) => s.name.toUpperCase() === q) ||
      stocks.find((s) => s.name.toUpperCase().includes(q) && q.length >= 3) ||
      null
    );
  }

  async runHourlyMarketTick() {
    const all = await this.getAllStocks();
    const changeCount = Math.floor(Math.random() * 6) + 7; // 7..12 companies
    const shuffled = [...all].sort(() => Math.random() - 0.5);
    const movers = new Set(shuffled.slice(0, changeCount).map((s) => s.ticker));

    const changedReport = [];

    for (const stock of all) {
      if (!movers.has(stock.ticker)) {
        await this.#db.collection('stocks').updateOne(
          { ticker: stock.ticker },
          { $set: { prevPrice: stock.price, changePct: 0, updatedAt: new Date() } }
        );
        continue;
      }

      const swing = (Math.random() * 2 - 1) * (stock.volatility || 0.15);
      const rawNext = stock.price * (1 + swing);
      const nextPrice = Math.max(10.0, round1(rawNext));
      const changePct = round1(((nextPrice - stock.price) / stock.price) * 100);

      await this.#db.collection('stocks').updateOne(
        { ticker: stock.ticker },
        {
          $set: {
            prevPrice: stock.price,
            price: nextPrice,
            changePct,
            updatedAt: new Date(),
          },
        }
      );

      changedReport.push({
        ticker: stock.ticker,
        name: stock.name,
        price: nextPrice,
        changePct,
      });
    }

    await this.#broadcastMarketNews(changedReport);
    return changedReport;
  }

  async #broadcastMarketNews(changedReport) {
    if (!this.#client || changedReport.length === 0) return;
    const channelId = process.env.STOCK_MARKET_CHANNEL_ID?.trim();
    if (!channelId) return;

    const channel =
      this.#client.channels.cache.get(channelId) ||
      (await this.#client.channels.fetch(channelId).catch(() => null));
    if (!channel || !channel.isTextBased()) return;

    const banner = await new StockNewsRenderer().render(changedReport);
    const lines = changedReport.map((s) => {
      const icon = s.changePct > 0 ? EMOJIS.stockUp : s.changePct < 0 ? EMOJIS.stockDown : EMOJIS.stockFlat;
      const sign = s.changePct > 0 ? `+${s.changePct.toFixed(1)}%` : `${s.changePct.toFixed(1)}%`;
      return `${icon} **${s.ticker}** (${s.name}) — \`AX$${s.price.toFixed(1)}\` (**${sign}**)`;
    });

    const embedBuilt = new BaseEmbed({
      title: '📺 AXOLOSINT Cyber Exchange • Hourly Market Report',
      description: lines.join('\n'),
      color: 0x38bdf8,
      footer: 'Anchor AXO • Next market fluctuation in 1 hour',
    }).build();

    embedBuilt.embeds[0].setImage('attachment://axo-stock-news.png');
    embedBuilt.files.push(banner);

    await channel.send(embedBuilt).catch((err) => {
      console.error('[StockService] Failed posting hourly market news:', err);
    });
  }

  async buyShares(guildId, userId, companyQuery, quantity) {
    const qty = Math.floor(Number(quantity));
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
      return { ok: false, reason: 'Quantity must be between **1** and **99** shares.' };
    }

    const stocks = await this.getAllStocks();
    const stock = this.findStockByQuery(stocks, companyQuery);
    if (!stock) {
      return { ok: false, reason: `Unknown company or ticker: \`${companyQuery}\`.` };
    }

    const { perks } = await this.#profileService.getMemberPerks(guildId, userId);
    const totalCost = round1(stock.price * qty);

    const spent = await this.#profileService.spendCurrency(guildId, userId, totalCost);
    if (!spent.ok) {
      return {
        ok: false,
        reason: `You need **AX$${totalCost.toFixed(1)}** to buy **${qty}x ${stock.ticker}**, but your wallet only has **AX$${spent.profile?.wallet?.toFixed(1) ?? 0}**.`,
      };
    }

    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      {
        $inc: { [`portfolio.${stock.ticker}`]: qty },
        $set: { updatedAt: new Date() },
      }
    );

    return {
      ok: true,
      stock,
      qty,
      totalCost,
      edgePct: perks.stockEdgePct,
      newWallet: spent.profile.wallet,
    };
  }

  async sellShares(guildId, userId, companyQuery, quantity) {
    const qty = Math.floor(Number(quantity));
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
      return { ok: false, reason: 'Quantity must be between **1** and **99** shares.' };
    }

    const stocks = await this.getAllStocks();
    const stock = this.findStockByQuery(stocks, companyQuery);
    if (!stock) {
      return { ok: false, reason: `Unknown company or ticker: \`${companyQuery}\`.` };
    }

    const res = await this.#db.collection('profiles').findOneAndUpdate(
      { guildId, userId, [`portfolio.${stock.ticker}`]: { $gte: qty } },
      {
        $inc: { [`portfolio.${stock.ticker}`]: -qty },
        $set: { updatedAt: new Date() },
      },
      { returnDocument: 'after' }
    );

    const updated = res && 'value' in res ? res.value : res;
    if (!updated) {
      return { ok: false, reason: `You do not own **${qty}** shares of **${stock.ticker}**.` };
    }

    const { perks } = await this.#profileService.getMemberPerks(guildId, userId);
    // 5% market spread reduced by Intellect edge (never exceeds 1.0x to prevent same-tick arbitrage)
    const sellFactor = Math.min(1.0, 0.95 + (perks.stockEdgePct / 100) * 0.25);
    const payout = round1(stock.price * qty * sellFactor);
    const afterWallet = await this.#profileService.addCurrency(guildId, userId, payout, false);

    return {
      ok: true,
      stock,
      qty,
      payout,
      edgePct: perks.stockEdgePct,
      newWallet: afterWallet?.wallet ?? payout,
    };
  }
}