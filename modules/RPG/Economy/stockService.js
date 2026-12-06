import { BaseEmbed } from '../../../core/embed.js';
import { EMOJIS } from '../../../core/emojis.js';
import { round1 } from '../Profile/profileService.js';
import { STOCK_COMPANIES } from './economyData.js';
import { StockNewsRenderer } from './stockNewsRenderer.js';

const HOUR_MS = 60 * 60 * 1000;
const MAX_ROTATIONS = 30;

export class StockService {
  #db;
  #profileService;
  #client = null;
  #alignTimer = null;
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
    if (this.#alignTimer) clearTimeout(this.#alignTimer);
    if (this.#tickTimer) clearInterval(this.#tickTimer);

    const msUntilNextHour = HOUR_MS - (Date.now() % HOUR_MS);
    this.#alignTimer = setTimeout(() => {
      this.runHourlyMarketTick();
      this.#tickTimer = setInterval(() => this.runHourlyMarketTick(), HOUR_MS);
    }, msUntilNextHour);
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

  async recordPortfolioSnapshot(guildId, userId, profile = null, stocks = null) {
    if (!guildId || !userId) return;

    const [prof, allStocks] = await Promise.all([
      profile ? Promise.resolve(profile) : this.#profileService.getOrCreateProfile(guildId, userId),
      stocks ? Promise.resolve(stocks) : this.getAllStocks(),
    ]);

    const priceMap = new Map(allStocks.map((s) => [s.ticker, Number(s.price || 0)]));
    const portfolio = prof.portfolio || {};

    let holdingsValue = 0;
    for (const [ticker, qty] of Object.entries(portfolio)) {
      const count = Number(qty || 0);
      if (count > 0) {
        holdingsValue += count * (priceMap.get(ticker) || 0);
      }
    }

    holdingsValue = round1(holdingsValue);
    const walletValue = round1(Number(prof.wallet || 0));
    const totalEquity = round1(holdingsValue + walletValue);
    const rotationKey = Math.floor(Date.now() / HOUR_MS);

    await this.#db.collection('portfolio_history').updateOne(
      { guildId, userId, rotationKey },
      {
        $set: {
          holdingsValue,
          walletValue,
          totalEquity,
          recordedAt: new Date(),
        },
      },
      { upsert: true }
    );
  }

  async snapshotAllGuildPortfolios(guildId) {
    const stocks = await this.getAllStocks();
    const profiles = await this.#db.collection('profiles').find({ guildId }).toArray();

    for (const rawProf of profiles) {
      const normalized = await this.#profileService.getOrCreateProfile(guildId, rawProf.userId);
      await this.recordPortfolioSnapshot(guildId, rawProf.userId, normalized, stocks);

      const oldDocs = await this.#db
        .collection('portfolio_history')
        .find({ guildId, userId: rawProf.userId }, { projection: { _id: 1 } })
        .sort({ recordedAt: -1 })
        .skip(MAX_ROTATIONS)
        .toArray();

      if (oldDocs.length > 0) {
        await this.#db
          .collection('portfolio_history')
          .deleteMany({ _id: { $in: oldDocs.map((d) => d._id) } })
          .catch(() => {});
      }
    }
  }

  async getPortfolioHistory(guildId, userId, range = '7r') {
    const now = Date.now();
    const limit = range === '30r' ? 30 : 7;

    const pointsDesc = await this.#db
      .collection('portfolio_history')
      .find({ guildId, userId })
      .sort({ recordedAt: -1 })
      .limit(limit)
      .toArray();
    const points = pointsDesc.reverse();

    const [currentProfile, stocks] = await Promise.all([
      this.#profileService.getOrCreateProfile(guildId, userId),
      this.getAllStocks(),
    ]);

    const priceMap = new Map(stocks.map((s) => [s.ticker, Number(s.price || 0)]));
    let liveHoldings = 0;
    for (const [ticker, qty] of Object.entries(currentProfile.portfolio || {})) {
      const count = Number(qty || 0);
      if (count > 0) liveHoldings += count * (priceMap.get(ticker) || 0);
    }
    liveHoldings = round1(liveHoldings);
    const wallet = round1(Number(currentProfile.wallet || 0));
    const liveEquity = round1(liveHoldings + wallet);

    const series = points.map((p) => {
      const eq = round1(
        Number(p.totalEquity ?? Number(p.holdingsValue ?? 0) + Number(p.walletValue ?? 0))
      );
      return {
        value: eq,
        holdingsValue: round1(Number(p.holdingsValue ?? 0)),
        totalEquity: eq,
        ts: new Date(p.recordedAt).getTime(),
      };
    });

    if (series.length === 0 || round1(series[series.length - 1].value) !== liveEquity) {
      series.push({
        value: liveEquity,
        holdingsValue: liveHoldings,
        totalEquity: liveEquity,
        ts: now,
      });
    }

    const startVal = series[0]?.value ?? 0;
    const currentVal = series[series.length - 1]?.value ?? 0;
    const delta = round1(currentVal - startVal);
    const deltaPct = startVal > 0 ? round1((delta / startVal) * 100) : 0;

    let highVal = currentVal;
    let lowVal = currentVal;
    for (const pt of series) {
      if (pt.value > highVal) highVal = pt.value;
      if (pt.value < lowVal) lowVal = pt.value;
    }

    return {
      range,
      points: series,
      startVal,
      currentVal,
      highVal: round1(highVal),
      lowVal: round1(lowVal),
      delta,
      deltaPct,
      wallet,
    };
  }

  async runHourlyMarketTick() {
    const all = await this.getAllStocks();
    const changeCount = Math.floor(Math.random() * 6) + 7;
    const shuffled = [...all].sort(() => Math.random() - 0.5);
    const movers = new Set(shuffled.slice(0, changeCount).map((s) => s.ticker));

    const changedReport = [];

    for (const stock of all) {
      if (!movers.has(stock.ticker)) {
        await this.#db.collection('stocks').updateOne(
          { ticker: stock.ticker },
          {
            $set: { prevPrice: stock.price, changePct: 0, updatedAt: new Date() },
            $push: {
              history: {
                $each: [{ price: stock.price, changePct: 0, ts: new Date() }],
                $slice: -MAX_ROTATIONS,
              },
            },
          }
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
          $push: {
            history: {
              $each: [{ price: nextPrice, changePct, ts: new Date() }],
              $slice: -MAX_ROTATIONS,
            },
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

    if (this.#client?.guilds?.cache?.size) {
      for (const guild of this.#client.guilds.cache.values()) {
        await this.snapshotAllGuildPortfolios(guild.id).catch((err) => {
          console.error(`[StockService] Failed snapshotting guild ${guild.id}:`, err);
        });
      }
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

    const currentShares = Number(spent.profile.portfolio?.[stock.ticker] || 0);
    const currentCost = Number(spent.profile.portfolioCost?.[stock.ticker] ?? currentShares * stock.price);
    const nextCost = round1(currentCost + totalCost);

    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      {
        $inc: { [`portfolio.${stock.ticker}`]: qty },
        $set: {
          [`portfolioCost.${stock.ticker}`]: nextCost,
          updatedAt: new Date(),
        },
      }
    );

    await this.recordPortfolioSnapshot(guildId, userId, null, stocks).catch(() => {});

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

    const remainingShares = Number(updated.portfolio?.[stock.ticker] || 0);
    const prevShares = remainingShares + qty;
    const prevCost = Number(updated.portfolioCost?.[stock.ticker] ?? prevShares * stock.price);

    if (remainingShares <= 0) {
      await this.#db.collection('profiles').updateOne(
        { guildId, userId },
        { $unset: { [`portfolio.${stock.ticker}`]: '', [`portfolioCost.${stock.ticker}`]: '' } }
      );
    } else {
      const nextCost = round1(prevCost * (remainingShares / prevShares));
      await this.#db.collection('profiles').updateOne(
        { guildId, userId },
        { $set: { [`portfolioCost.${stock.ticker}`]: nextCost } }
      );
    }

    const { perks } = await this.#profileService.getMemberPerks(guildId, userId);
    const sellFactor = Math.min(1.0, 0.95 + (perks.stockEdgePct / 100) * 0.25);
    const payout = round1(stock.price * qty * sellFactor);
    const afterWallet = await this.#profileService.addCurrency(guildId, userId, payout, false);

    await this.recordPortfolioSnapshot(guildId, userId, null, stocks).catch(() => {});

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