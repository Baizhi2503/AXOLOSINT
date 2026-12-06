import { createHash } from 'node:crypto';
import { BaseEmbed } from '../../../core/embed.js';
import { EMOJIS } from '../../../core/emojis.js';
import { round1 } from '../Profile/profileService.js';
import { STOCK_COMPANIES } from './economyData.js';
import { calculateFundamentalReturn, calculateValuation } from './fundamentalsMath.js';
import { EarningsService } from './earningsService.js';
import { MarketIndexService } from './marketIndexService.js';
import {
  EVENT_COOLDOWNS_MS,
  applyConditionAlignment,
  applyPriceFloorAndPrecision,
  calculateMarketReturn,
  createEarningsMarketEvent,
  eventContributionForStock,
  generateMarketEvent,
  getEventPressure,
} from './marketEventData.js';
import { StockNewsRenderer } from './stockNewsRenderer.js';

const MARKET_INTERVAL_MS = 30 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const TWO_HOURS_MS = 2 * HOUR_MS;
const MAX_ROTATIONS = 48;
const MAX_PORTFOLIO_ROTATIONS = 30;
const MAX_TICK_MOVE = 0.04;
const TICK_LOCK_MS = 15 * 60 * 1000;
const MARKET_CONDITIONS = {
  bull: { drift: 0.004, noise: 1, minTicks: 6, maxTicks: 18 },
  bear: { drift: -0.0045, noise: 1.05, minTicks: 6, maxTicks: 16 },
  sideways: { drift: 0, noise: 0.8, minTicks: 8, maxTicks: 20 },
  high_volatility: { drift: 0, noise: 1.7, minTicks: 3, maxTicks: 8 },
  recovery: { drift: 0.003, noise: 1.1, minTicks: 5, maxTicks: 12 },
};
const SECTOR_MARKET_BETA = {
  AI: 1.25,
  Aerospace: 1.15,
  Robotics: 1.1,
  Semiconductors: 1.2,
  Defence: 0.72,
  Energy: 0.82,
  Fintech: 1.05,
  Networking: 0.95,
  Cybersecurity: 0.9,
  'Security Research': 1.08,
  'Threat Intelligence': 1.02,
  Cryptography: 1.0,
  'Network Security': 0.88,
  'Security Analytics': 0.98,
  'Application Security': 0.96,
  'Digital Forensics': 0.92,
};
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const randomBetween = (min, max) => min + Math.random() * (max - min);
const randomInt = (min, max) => Math.floor(randomBetween(min, max + 1));

function chooseWeighted(entries) {
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = Math.random() * total;
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return value;
  }
  return entries[entries.length - 1][0];
}

export class StockService {
  #db;
  #profileService;
  #earningsService;
  #marketIndexService;
  #client = null;
  #alignTimer = null;
  #tickTimer = null;
  #tickPromise = null;

  constructor(db, profileService, earningsService = new EarningsService(db), marketIndexService = new MarketIndexService(db)) {
    this.#db = db;
    this.#profileService = profileService;
    this.#earningsService = earningsService;
    this.#marketIndexService = marketIndexService;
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
          $set: {
            sector: comp.sector,
            description: comp.description,
          },
        },
        { upsert: true }
      );
    }

    await this.#db.collection('market_candles').createIndex(
      { ticker: 1, interval: 1, timestamp: 1 },
      { unique: true, name: 'ticker_interval_timestamp_unique' }
    );
    await this.#db.collection('market_events').createIndex(
      { status: 1, expiresAt: 1 },
      { name: 'status_expiration' }
    );
    await this.#db.collection('market_events').createIndex(
      { targetType: 1, target: 1, createdAt: -1 },
      { name: 'target_recent_events' }
    );
    await this.#db.collection('market_events').createIndex(
      { createdAt: 1 },
      { name: 'created_at_window' }
    );
    const stocks = await this.getAllStocks();
    await this.#db.collection('market_state').updateOne(
      { _id: 'global' },
      {
        $setOnInsert: {
          _id: 'global',
          marketCondition: 'sideways',
          conditionStartedAt: new Date(),
          conditionTicksRemaining: 12,
          sentiment: 0,
          sectorPerformance: {},
          lastTickKey: 0,
          lastSuccessfulTickAt: null,
          lastSummaryAt: new Date(),
          summaryBaseline: Object.fromEntries(stocks.map((s) => [s.ticker, Number(s.price || 0)])),
          tickLockUntil: new Date(0),
        },
      },
      { upsert: true }
    );
    await this.#earningsService.init(STOCK_COMPANIES);
    await this.#marketIndexService.init();
  }

  startMarketTicker(client) {
    this.#client = client;
    this.#marketIndexService.setClient(client);
    this.#marketIndexService.dispatchPending(client).catch((err) => {
      console.error('[StockService] Failed recovering pending AXOSE publications at startup:', err);
    });
    if (this.#alignTimer) clearTimeout(this.#alignTimer);
    if (this.#tickTimer) clearInterval(this.#tickTimer);
    this.#alignTimer = null;
    this.#tickTimer = null;
    this.#client = client;
    const remainder = Date.now() % MARKET_INTERVAL_MS;
    const msUntilNextBoundary = remainder === 0 ? 0 : MARKET_INTERVAL_MS - remainder;
    this.#alignTimer = setTimeout(() => {
      this.runMarketTick().catch((err) => {
        console.error('[StockService] Market tick failed; persisted state will be retried:', err);
      });
      this.#tickTimer = setInterval(() => {
        this.runMarketTick().catch((err) => {
          console.error('[StockService] Market tick failed; persisted state will be retried:', err);
        });
      }, MARKET_INTERVAL_MS);
      this.#tickTimer.unref?.();
    }, msUntilNextBoundary);
    this.#alignTimer.unref?.();
  }

  // Compatibility alias for existing integrations.
  startHourlyTicker(client) {
    this.startMarketTicker(client);
  }

  async stopMarketTicker() {
    if (this.#alignTimer) clearTimeout(this.#alignTimer);
    if (this.#tickTimer) clearInterval(this.#tickTimer);
    this.#alignTimer = null;
    this.#tickTimer = null;
    if (this.#tickPromise) {
      await this.#tickPromise.catch((err) => {
        console.error('[StockService] In-flight market tick failed during shutdown:', err);
      });
    }
  }

  async getAllStocks() {
    const docs = await this.#db.collection('stocks').find({}).toArray();
    const orderMap = new Map(STOCK_COMPANIES.map((c, idx) => [c.ticker, idx]));
    return docs.sort((a, b) => (orderMap.get(a.ticker) ?? 99) - (orderMap.get(b.ticker) ?? 99));
  }

  async getCompanyAnalysis(ticker) {
    const normalizedTicker = String(ticker || '').trim().toUpperCase();
    const [stock, fundamentals, earnings] = await Promise.all([
      this.#db.collection('stocks').findOne({ ticker: normalizedTicker }),
      this.#earningsService.getFundamentals(normalizedTicker),
      this.#earningsService.getRecentReports(normalizedTicker, 4),
    ]);
    if (!stock || !fundamentals) return null;
    return {
      stock,
      fundamentals,
      valuation: calculateValuation(fundamentals, stock.price),
      earnings,
    };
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
        .skip(MAX_PORTFOLIO_ROTATIONS)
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
    const normalizedRange = ['7r', '30r', 'all'].includes(range) ? range : '7r';
    const limit = normalizedRange === '30r' ? 30 : normalizedRange === '7r' ? 7 : null;
    const snapshotDocs = await this.#db
      .collection('portfolio_history')
      .find({ guildId, userId })
      .toArray();
    const validSnapshots = snapshotDocs.flatMap((doc) => {
      const ts = new Date(doc.recordedAt).getTime();
      const walletValue = Number(doc.walletValue ?? 0);
      const holdingsValue = Number(doc.holdingsValue ?? 0);
      const totalEquity = Number(doc.totalEquity ?? (walletValue + holdingsValue));
      if (!Number.isFinite(ts) || !Number.isFinite(walletValue) || !Number.isFinite(holdingsValue) || !Number.isFinite(totalEquity)) return [];
      return [{
        value: round1(totalEquity),
        totalEquity: round1(totalEquity),
        holdingsValue: round1(holdingsValue),
        walletValue: round1(walletValue),
        ts,
        rotationKey: Number(doc.rotationKey || 0),
        live: false,
      }];
    }).sort((a, b) => a.ts - b.ts || a.rotationKey - b.rotationKey);
    const points = limit ? validSnapshots.slice(-limit) : validSnapshots;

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

    const series = [...points];

    if (
      series.length === 0 ||
      round1(series[series.length - 1].value) !== liveEquity ||
      round1(series[series.length - 1].holdingsValue) !== liveHoldings
    ) {
      series.push({
        value: liveEquity,
        holdingsValue: liveHoldings,
        totalEquity: liveEquity,
        ts: now,
        live: true,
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
      range: normalizedRange,
      points: series,
      startVal,
      currentVal,
      highVal: round1(highVal),
      lowVal: round1(lowVal),
      delta,
      deltaPct,
      wallet,
      holdingsValue: liveHoldings,
      storedCount: points.length,
      liveIncluded: series.some((point) => point.live),
    };
  }

  async runMarketTick() {
    if (this.#tickPromise) return this.#tickPromise;
    this.#tickPromise = this.#runMarketTick().finally(() => {
      this.#tickPromise = null;
    });
    return this.#tickPromise;
  }

  // Compatibility alias for existing integrations.
  runHourlyMarketTick() {
    return this.runMarketTick();
  }

  async #runMarketTick() {
    const now = Date.now();
    const tickKey = Math.floor(now / MARKET_INTERVAL_MS) * MARKET_INTERVAL_MS;
    const owner = `${process.pid}:${tickKey}:${Math.random().toString(36).slice(2)}`;
    const stateCol = this.#db.collection('market_state');
    const lockRes = await stateCol.findOneAndUpdate(
      { _id: 'global', tickLockUntil: { $lte: new Date(now) } },
      { $set: { tickLockOwner: owner, tickLockUntil: new Date(now + TICK_LOCK_MS) } },
      { returnDocument: 'after' }
    );
    const lockedState = lockRes && 'value' in lockRes ? lockRes.value : lockRes;
    if (!lockedState || lockedState.tickLockOwner !== owner) return [];

    try {
      let plan = lockedState.pendingTick;
      if (!plan) {
        if (tickKey <= Number(lockedState.lastTickKey || 0)) return [];
        const allStocks = (await this.getAllStocks()).filter((stock) =>
          STOCK_COMPANIES.some((company) => company.ticker === stock.ticker)
        );
        plan = await this.#prepareTickPlan(lockedState, allStocks, tickKey, now);
        const saved = await stateCol.updateOne(
          { _id: 'global', tickLockOwner: owner, lastTickKey: lockedState.lastTickKey || 0 },
          { $set: { pendingTick: plan } }
        );
        if (!saved.matchedCount) throw new Error('Market tick lock was lost before the plan was saved.');
      }

      const changedReport = await this.#applyTickPlan(plan, owner);
      this.#marketIndexService.dispatchPending(this.#client).catch((err) => {
        console.error('[StockService] AXOSE publication worker failed:', err);
      });
      if (plan.tickKey % HOUR_MS === 0 && this.#client?.guilds?.cache?.size) {
        for (const guild of this.#client.guilds.cache.values()) {
          await this.snapshotAllGuildPortfolios(guild.id).catch((err) => {
            console.error(`[StockService] Failed snapshotting guild ${guild.id}:`, err);
          });
        }
      }

      const announcementReport = plan.summary ? plan.summaryReport : changedReport;
      const [announcementClaim, earningsClaim] = await Promise.all([
        this.#claimEventAnnouncements(plan.summary, plan.tickKey),
        this.#claimEarningsAnnouncements(plan.tickKey),
      ]);
      const batchParts = [announcementClaim.batchId, earningsClaim.batchId].filter(Boolean);
      const batchId = batchParts.length > 1
        ? createHash('sha256').update(batchParts.sort().join('|')).digest('hex').slice(0, 20)
        : batchParts[0] || null;
      const meaningful = plan.summary ||
        announcementReport.some((stock) => Math.abs(stock.changePct) >= 0.2) ||
        announcementClaim.events.length > 0 || earningsClaim.reports.length > 0 || Boolean(plan.conditionChanged);
      if (meaningful) {
        try {
          const message = await this.#broadcastMarketNews(announcementReport, {
            summary: plan.summary,
            marketCondition: plan.nextState.marketCondition,
            events: announcementClaim.events,
            earningsReports: earningsClaim.reports,
            conditionChanged: plan.conditionChanged,
            batchId,
          });
          if (announcementClaim.events.length || earningsClaim.reports.length) {
            if (!message?.id) throw new Error('Discord did not return a message ID for the event batch.');
          }
          if (announcementClaim.events.length) {
            await this.#finishEventAnnouncementClaim(announcementClaim, message);
          }
          if (earningsClaim.reports.length) await this.#finishEarningsAnnouncementClaim(earningsClaim, message);
        } catch (err) {
          if (announcementClaim.events.length) {
            await this.#releaseEventAnnouncementClaim(announcementClaim, err).catch((releaseErr) => {
              console.error('[StockService] Failed releasing event announcement claim:', releaseErr);
            });
          }
          if (earningsClaim.reports.length) {
            await this.#releaseEarningsAnnouncementClaim(earningsClaim, err).catch((releaseErr) => {
              console.error('[StockService] Failed releasing earnings announcement claim:', releaseErr);
            });
          }
          console.error('[StockService] Announcement failed after completed market tick:', err);
        }
      }
      return changedReport;
    } finally {
      await stateCol.updateOne(
        { _id: 'global', tickLockOwner: owner },
        { $set: { tickLockUntil: new Date(0) }, $unset: { tickLockOwner: '' } }
      ).catch((err) => console.error('[StockService] Failed releasing market tick lock:', err));
    }
  }

  async #prepareTickPlan(state, stocks, tickKey, now) {
    const eventsCol = this.#db.collection('market_events');
    const [activeEvents, recentEvents, expiredEvents] = await Promise.all([
      eventsCol.find({ status: { $in: ['active', 'decaying'] }, expiresAt: { $gt: new Date(now) } }).toArray(),
      eventsCol.find({ createdAt: { $gte: new Date(now - EVENT_COOLDOWNS_MS.marketTarget) } }).toArray(),
      eventsCol.find({ status: { $in: ['active', 'decaying'] }, expiresAt: { $lte: new Date(now) } }).toArray(),
    ]);

    let condition = state.marketCondition || 'sideways';
    let conditionStartedAt = state.conditionStartedAt || new Date(now);
    let conditionTicksRemaining = Math.max(0, Number(state.conditionTicksRemaining ?? 8) - 1);
    let conditionChanged = false;
    if (conditionTicksRemaining === 0) {
      const transitions = {
        bull: [['bull', 0.38], ['sideways', 0.30], ['bear', 0.14], ['high_volatility', 0.10], ['recovery', 0.08]],
        bear: [['bear', 0.32], ['sideways', 0.25], ['high_volatility', 0.20], ['recovery', 0.23]],
        sideways: [['sideways', 0.48], ['bull', 0.20], ['bear', 0.16], ['high_volatility', 0.10], ['recovery', 0.06]],
        high_volatility: [['sideways', 0.38], ['bull', 0.18], ['bear', 0.20], ['high_volatility', 0.12], ['recovery', 0.12]],
        recovery: [['bull', 0.45], ['sideways', 0.35], ['bear', 0.10], ['high_volatility', 0.10]],
      };
      const nextCondition = chooseWeighted(transitions[condition] || transitions.sideways);
      conditionChanged = nextCondition !== condition;
      condition = nextCondition;
      conditionStartedAt = new Date(now);
      const duration = MARKET_CONDITIONS[condition];
      conditionTicksRemaining = randomInt(duration.minTicks, duration.maxTicks);
    }

    const conditionProfile = MARKET_CONDITIONS[condition] || MARKET_CONDITIONS.sideways;
    const nextSentiment = round1(clamp(
      Number(state.sentiment || 0) * 0.75 + randomBetween(-0.4, 0.4),
      -2,
      2
    ));
    const sectorPerformance = {};
    const sectors = new Set(stocks.map((stock) => stock.sector || 'Unclassified'));
    for (const sector of sectors) {
      const shock = clamp(
        conditionProfile.drift * (SECTOR_MARKET_BETA[sector] || 1) * 0.45 +
          randomBetween(-0.0055, 0.0055) * conditionProfile.noise +
          nextSentiment * 0.0005,
        -0.018,
        0.018
      );
      const previous = Number(state.sectorPerformance?.[sector]?.rollingPct || 0);
      sectorPerformance[sector] = {
        lastPct: round1(shock * 100),
        rollingPct: round1(previous * 0.7 + shock * 100 * 0.3),
      };
    }

    const earningsReport = await this.#earningsService.prepareDueReport({
      stocks,
      activeEvents,
      recentEvents,
      tickKey,
      now,
      intervalMs: MARKET_INTERVAL_MS,
      createEvent: createEarningsMarketEvent,
    });
    if (earningsReport?.event) {
      earningsReport.report.eventId = earningsReport.event._id;
    }
    const newEvent = earningsReport?.event || generateMarketEvent({
      stocks,
      activeEvents,
      recentEvents,
      tickKey,
      now,
      intervalMs: MARKET_INTERVAL_MS,
    });
    const fundamentalRows = await this.#db.collection('company_fundamentals')
      .find({ _id: { $in: stocks.map((stock) => stock.ticker) } })
      .toArray();
    const fundamentalsByTicker = new Map(fundamentalRows.map((row) => [row.ticker, row]));
    const eventPressureUpdates = activeEvents.flatMap((event) => {
      if (event.eventSchemaVersion !== 1) return [];
      const ageTicks = Math.floor((tickKey - Number(event.initialImpactAppliedTickKey)) / MARKET_INTERVAL_MS);
      const pressureReturn = getEventPressure(event, tickKey, MARKET_INTERVAL_MS);
      if (ageTicks < 1) return [];
      return [{
        eventId: event._id,
        status: 'decaying',
        pressureReturn,
        lastPressureTickKey: tickKey,
      }];
    });
    const configuredLimitPct = Number(process.env.STOCK_MAX_TICK_MOVE_PCT);
    const maxTickMove = Number.isFinite(configuredLimitPct) && configuredLimitPct > 0
      ? clamp(configuredLimitPct / 100, 0.005, MAX_TICK_MOVE)
      : MAX_TICK_MOVE;
    const movements = [];
    const nextPrices = {};

    for (const stock of stocks) {
      const currentPrice = Math.max(1, Number(stock.price || stock.basePrice || 1));
      const volatility = clamp(Number(stock.volatility || 0.15), 0.05, 0.35);
      const sector = stock.sector || 'Unclassified';
      const sectorShock = Number(sectorPerformance[sector]?.lastPct || 0) / 100;
      const directEventShock = newEvent
        ? eventContributionForStock(newEvent, stock, { initial: true })
        : 0;
      const continuingEventShock = activeEvents.reduce((sum, event) => {
        const pressure = getEventPressure(event, tickKey, MARKET_INTERVAL_MS);
        return sum + eventContributionForStock(event, stock, { pressure });
      }, 0);
      const rawEventShock = directEventShock + continuingEventShock;
      const companyNoise = randomBetween(-1, 1) * volatility * 0.04 * conditionProfile.noise;
      const sentimentReturn = nextSentiment * 0.0008;
      const eventShock = applyConditionAlignment(rawEventShock, conditionProfile.drift);
      const fundamentalReturn = calculateFundamentalReturn(fundamentalsByTicker.get(stock.ticker), currentPrice);
      // Apply company noise, event sources and condition alignment before the existing total tick cap.
      const rawReturn = calculateMarketReturn({
        drift: conditionProfile.drift,
        sectorShock,
        sentimentReturn,
        companyNoise,
        eventImpact: eventShock,
        fundamentalReturn,
        maxTickMove,
      });
      const nextPrice = applyPriceFloorAndPrecision(currentPrice, rawReturn);
      const changePct = round1(((nextPrice - currentPrice) / currentPrice) * 100);
      const volume = Math.max(0, Math.round(randomBetween(100, 1000) * (1 + volatility * 2)));
      movements.push({
        ticker: stock.ticker,
        name: stock.name,
        sector,
        open: round1(currentPrice),
        high: round1(Math.max(currentPrice, nextPrice)),
        low: round1(Math.min(currentPrice, nextPrice)),
        close: nextPrice,
        price: nextPrice,
        prevPrice: round1(currentPrice),
        changePct,
        volume,
      });
      nextPrices[stock.ticker] = nextPrice;
    }

    const summary = now - new Date(state.lastSummaryAt || now).getTime() >= TWO_HOURS_MS;
    const baseline = state.summaryBaseline || {};
    const summaryReport = movements
      .map((movement) => {
        const opening = Number(baseline[movement.ticker] ?? movement.prevPrice);
        return {
          ...movement,
          prevPrice: opening,
          changePct: opening > 0 ? round1(((movement.price - opening) / opening) * 100) : 0,
        };
      })
      .filter((movement) => movement.price !== movement.prevPrice)
      .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));

    return {
      tickKey,
      createdAt: now,
      interval: '30m',
      summary,
      conditionChanged,
      newEvent,
      earningsReport,
      expiredEventIds: expiredEvents.map((event) => event._id || event.eventId),
      eventPressureUpdates,
      movements,
      summaryReport,
      nextState: {
        marketCondition: condition,
        conditionStartedAt,
        conditionTicksRemaining,
        sentiment: nextSentiment,
        sectorPerformance,
        lastTickKey: tickKey,
        lastSuccessfulTickAt: new Date(now),
        lastSummaryAt: summary ? new Date(now) : state.lastSummaryAt || new Date(now),
        summaryBaseline: summary ? nextPrices : baseline,
      },
    };
  }

  async #applyTickPlan(plan, owner) {
    const stockCol = this.#db.collection('stocks');
    const eventCol = this.#db.collection('market_events');
    const candleCol = this.#db.collection('market_candles');
    const timestamp = new Date(plan.tickKey);

    if (plan.earningsReport) await this.#earningsService.applyTickReport(plan.earningsReport);

    if (plan.expiredEventIds.length) {
      await eventCol.updateMany(
        { _id: { $in: plan.expiredEventIds }, status: { $in: ['active', 'decaying'] } },
        { $set: { status: 'expired' } }
      );
    }
    if (plan.newEvent) {
      const recoveredEvent = new Date(plan.newEvent.expiresAt).getTime() <= Date.now()
        ? { ...plan.newEvent, status: 'expired' }
        : plan.newEvent;
      await eventCol.updateOne(
        { _id: recoveredEvent._id },
        { $setOnInsert: recoveredEvent },
        { upsert: true }
      );
    }
    for (const update of plan.eventPressureUpdates || []) {
      await eventCol.updateOne(
        {
          _id: update.eventId,
          eventSchemaVersion: 1,
          status: { $in: ['active', 'decaying'] },
          lastPressureTickKey: { $lt: plan.tickKey },
        },
        {
          $set: {
            status: update.status,
            lastPressureTickKey: update.lastPressureTickKey,
            lastPressureReturn: update.pressureReturn,
          },
        }
      );
    }

    for (const movement of plan.movements) {
      await stockCol.updateOne(
        { ticker: movement.ticker, lastMarketTickId: { $ne: plan.tickKey } },
        {
          $set: {
            prevPrice: movement.prevPrice,
            price: movement.price,
            changePct: movement.changePct,
            updatedAt: timestamp,
            lastMarketTickId: plan.tickKey,
          },
          $push: {
            history: {
              $each: [{ price: movement.price, changePct: movement.changePct, ts: timestamp }],
              $slice: -MAX_ROTATIONS,
            },
          },
        }
      );
      await candleCol.updateOne(
        { ticker: movement.ticker, interval: '30m', timestamp },
        {
          $setOnInsert: {
            ticker: movement.ticker,
            open: movement.open,
            high: movement.high,
            low: movement.low,
            close: movement.close,
            volume: movement.volume,
            interval: '30m',
            timestamp,
          },
        },
        { upsert: true }
      );
    }

    await this.#marketIndexService.recordCompletedTick(plan.tickKey, {
      marketCondition: plan.nextState.marketCondition,
      sentiment: plan.nextState.sentiment,
    });

    const finalized = await this.#db.collection('market_state').updateOne(
      { _id: 'global', tickLockOwner: owner, 'pendingTick.tickKey': plan.tickKey },
      {
        $set: { ...plan.nextState, tickLockUntil: new Date(0) },
        $unset: { pendingTick: '', tickLockOwner: '' },
      }
    );
    if (!finalized.matchedCount) throw new Error('Market tick could not be finalized; pending plan retained for recovery.');

    return plan.movements
      .filter((movement) => movement.price !== movement.prevPrice)
      .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
  }

  async #claimEventAnnouncements(summary, tickKey) {
    const eventsCol = this.#db.collection('market_events');
    const now = new Date();
    const availability = {
      $and: [
        {
          $or: [
            { 'announcement.status': 'pending' },
            { 'announcement.status': 'sending', 'announcement.claimedUntil': { $lte: now } },
          ],
        },
        {
          $or: [
            { 'announcement.retryAt': { $exists: false } },
            { 'announcement.retryAt': null },
            { 'announcement.retryAt': { $lte: now } },
          ],
        },
      ],
    };
    const filter = {
      ...availability,
      status: { $ne: 'cancelled' },
      ...(!summary ? { severity: { $in: ['major', 'critical'] } } : {}),
    };
    const candidates = await eventsCol.find(filter).sort({ createdAt: 1 }).limit(3).toArray();
    if (!candidates.length) return { token: null, batchId: null, events: [] };

    const token = `announce-${tickKey}-${process.pid}-${Math.random().toString(36).slice(2, 9)}`;
    const claimedIds = [];
    for (const event of candidates) {
      const claim = await eventsCol.updateOne(
        { _id: event._id, status: { $ne: 'cancelled' }, ...availability },
        {
          $set: {
            'announcement.status': 'sending',
            'announcement.claimToken': token,
            'announcement.claimedUntil': new Date(now.getTime() + TICK_LOCK_MS),
          },
          $inc: { 'announcement.attempts': 1 },
        }
      );
      if (claim.matchedCount) claimedIds.push(event._id);
    }
    if (!claimedIds.length) return { token: null, batchId: null, events: [] };

    const batchId = createHash('sha256').update(claimedIds.slice().sort().join('|')).digest('hex').slice(0, 20);
    await eventsCol.updateMany(
      { _id: { $in: claimedIds }, 'announcement.claimToken': token },
      { $set: { 'announcement.batchId': batchId } }
    );
    const events = await eventsCol.find({ _id: { $in: claimedIds }, 'announcement.claimToken': token })
      .sort({ createdAt: 1 })
      .toArray();
    return { token, batchId, events };
  }

  async #finishEventAnnouncementClaim(claim, message) {
    const ids = claim.events.map((event) => event._id);
    if (!ids.length) return;
    await this.#db.collection('market_events').updateMany(
      { _id: { $in: ids }, 'announcement.claimToken': claim.token },
      {
        $set: {
          'announcement.status': 'sent',
          'announcement.messageId': message.id,
          'announcement.sentAt': new Date(),
        },
        $unset: {
          'announcement.claimToken': '',
          'announcement.claimedUntil': '',
          'announcement.retryAt': '',
          'announcement.lastError': '',
        },
      }
    );
  }

  async #releaseEventAnnouncementClaim(claim, error) {
    const ids = claim.events.map((event) => event._id);
    if (!ids.length) return;
    await this.#db.collection('market_events').updateMany(
      { _id: { $in: ids }, 'announcement.claimToken': claim.token },
      {
        $set: {
          'announcement.status': 'pending',
          'announcement.retryAt': new Date(Date.now() + 2 * 60 * 1000),
          'announcement.lastError': error?.name || 'delivery_failed',
        },
        $unset: { 'announcement.claimToken': '', 'announcement.claimedUntil': '' },
      }
    );
  }

  async #claimEarningsAnnouncements(tickKey) {
    const reportsCol = this.#db.collection('earnings_reports');
    const now = new Date();
    const availability = {
      $and: [
        {
          $or: [
            { 'announcement.status': 'pending' },
            { 'announcement.status': 'sending', 'announcement.claimedUntil': { $lte: now } },
          ],
        },
        {
          $or: [
            { 'announcement.retryAt': { $exists: false } },
            { 'announcement.retryAt': null },
            { 'announcement.retryAt': { $lte: now } },
          ],
        },
      ],
    };
    const candidates = await reportsCol.find({ status: 'reported', ...availability })
      .sort({ reportedAt: 1 })
      .limit(2)
      .toArray();
    if (!candidates.length) return { token: null, batchId: null, reports: [] };

    const token = `earnings-${tickKey}-${process.pid}-${Math.random().toString(36).slice(2, 9)}`;
    const claimedIds = [];
    for (const report of candidates) {
      const claim = await reportsCol.updateOne(
        { _id: report._id, status: 'reported', ...availability },
        {
          $set: {
            'announcement.status': 'sending',
            'announcement.claimToken': token,
            'announcement.claimedUntil': new Date(now.getTime() + TICK_LOCK_MS),
          },
          $inc: { 'announcement.attempts': 1 },
        }
      );
      if (claim.matchedCount) claimedIds.push(report._id);
    }
    if (!claimedIds.length) return { token: null, batchId: null, reports: [] };
    const batchId = createHash('sha256').update(claimedIds.slice().sort().join('|')).digest('hex').slice(0, 20);
    await reportsCol.updateMany(
      { _id: { $in: claimedIds }, 'announcement.claimToken': token },
      { $set: { 'announcement.batchId': batchId } }
    );
    const reports = await reportsCol.find({ _id: { $in: claimedIds }, 'announcement.claimToken': token })
      .sort({ reportedAt: 1 })
      .toArray();
    return { token, batchId, reports };
  }

  async #finishEarningsAnnouncementClaim(claim, message) {
    const reports = this.#db.collection('earnings_reports');
    const ids = claim.reports.map((report) => report._id);
    if (!ids.length) return;
    await reports.updateMany(
      { _id: { $in: ids }, 'announcement.claimToken': claim.token },
      {
        $set: {
          'announcement.status': 'sent',
          'announcement.messageId': message.id,
          'announcement.sentAt': new Date(),
        },
        $unset: {
          'announcement.claimToken': '',
          'announcement.claimedUntil': '',
          'announcement.retryAt': '',
          'announcement.lastError': '',
        },
      }
    );
    for (const report of claim.reports.filter((item) => item.eventId)) {
      await this.#db.collection('market_events').updateOne(
        { 'source.reportId': report.reportId },
        {
          $set: {
            'announcement.status': 'sent',
            'announcement.messageId': message.id,
            'announcement.sentAt': new Date(),
          },
          $unset: { 'announcement.claimToken': '', 'announcement.claimedUntil': '' },
        }
      );
    }
  }

  async #releaseEarningsAnnouncementClaim(claim, error) {
    const ids = claim.reports.map((report) => report._id);
    if (!ids.length) return;
    await this.#db.collection('earnings_reports').updateMany(
      { _id: { $in: ids }, 'announcement.claimToken': claim.token },
      {
        $set: {
          'announcement.status': 'pending',
          'announcement.retryAt': new Date(Date.now() + 2 * 60 * 1000),
          'announcement.lastError': error?.name || 'delivery_failed',
        },
        $unset: { 'announcement.claimToken': '', 'announcement.claimedUntil': '' },
      }
    );
  }

  async #broadcastMarketNews(changedReport, context = {}) {
    const hasEvents = Boolean(context.events?.length || context.earningsReports?.length);
    const needsMessage = Boolean(changedReport.length || hasEvents || context.conditionChanged || context.summary);
    if (!needsMessage) return null;
    if (!this.#client) throw new Error('Discord client is unavailable for the market announcement.');
    const channelId = process.env.STOCK_MARKET_CHANNEL_ID?.trim();
    if (!channelId) throw new Error('STOCK_MARKET_CHANNEL_ID is not configured.');

    const channel =
      this.#client.channels.cache.get(channelId) ||
      (await this.#client.channels.fetch(channelId).catch(() => null));
    if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
      throw new Error(`Configured market channel ${channelId} is unavailable or not sendable.`);
    }

    const earningsVisuals = (context.earningsReports || []).map((report) => ({
      format: 'ANALYST NOTE',
      severity: report.surprise?.severity || 'REPORT',
      direction: report.surprise?.direction || 'neutral',
      headline: `${report.ticker} • ${report.periodId} earnings report`,
    }));
    const banner = await new StockNewsRenderer().render(changedReport, {
      ...context,
      events: [...(context.events || []), ...earningsVisuals],
    });
    const lines = changedReport.slice(0, 30).map((stock) => {
      const icon = stock.changePct > 0 ? EMOJIS.stockUp : stock.changePct < 0 ? EMOJIS.stockDown : EMOJIS.stockFlat;
      const sign = stock.changePct > 0 ? `+${stock.changePct.toFixed(1)}%` : `${stock.changePct.toFixed(1)}%`;
      return `${icon} **${stock.ticker}** (${stock.name}) — \`AX$${stock.price.toFixed(1)}\` (**${sign}**)`;
    });

    const eventLines = (context.events || []).slice(0, 3).map((event) => {
      const tickers = (event.affectedTickers || []).slice(0, 8);
      const tickerLabel = tickers.length
        ? `${tickers.join(', ')}${(event.affectedTickers || []).length > tickers.length ? ` +${event.affectedTickers.length - tickers.length}` : ''}`
        : event.target;
      const impact = Number(event.impact || 0);
      const impactLabel = `${impact > 0 ? '+' : ''}${(impact * 100).toFixed(2)}%`;
      const timestamp = Math.floor(new Date(event.createdAt).getTime() / 1000);
      return [
        `**${event.format || 'COMPANY REPORT'} • ${String(event.severity || 'minor').toUpperCase()} • ${String(event.direction || 'neutral').toUpperCase()}**`,
        `**${event.headline}**`,
        `${event.article}`,
        `Target: ${event.targetName || event.target} • Tick impact: ${impactLabel} • Tickers: ${tickerLabel} • <t:${timestamp}:R>`,
      ].join('\n');
    });
    const earningsLines = (context.earningsReports || []).slice(0, 2).map((report) => {
      const direction = String(report.surprise?.direction || 'neutral').toUpperCase();
      const impact = report.eventId ? `Simulated tick impact: ${(Number(report.surprise?.impact || 0) * 100).toFixed(2)}%` : 'No material event shock';
      return [
        `**ANALYST NOTE • ${report.periodId} • ${direction}**`,
        `**${report.ticker} reports ${report.periodId} results**`,
        `Revenue: AX$${Number(report.actual?.revenue || 0).toLocaleString('en-US')} vs AX$${Number(report.expected?.revenue || 0).toLocaleString('en-US')} expected • EPS: AX$${Number(report.actual?.eps || 0).toFixed(2)} vs AX$${Number(report.expected?.eps || 0).toFixed(2)} expected • Composite surprise: ${Number(report.surprise?.compositePct || 0) > 0 ? '+' : ''}${Number(report.surprise?.compositePct || 0).toFixed(1)}%`,
        `${impact} • Fictional AXOLOSINT financial simulation.`,
      ].join('\n');
    });
    const header = [
        '**FICTIONAL AXOSE • AXOLOSINT MARKET SIMULATION — not real-world reporting.**',
      `**Market:** ${context.marketCondition || 'sideways'}${context.conditionChanged ? ' (condition changed)' : ''}`,
      ...(eventLines.length ? ['', ...eventLines] : []),
      ...(earningsLines.length ? ['', ...earningsLines] : []),
    ];
    const description = [...header, ...(lines.length ? ['', ...lines] : ['No material price moves this period.'])]
      .join('\n')
      .slice(0, 4000);

    const embedBuilt = new BaseEmbed({
      title: context.summary
        ? '📺 AXOLOSINT Exchange • 2-Hour Simulated Market Summary'
        : '📺 AXOLOSINT Exchange • 30-Minute Simulated Market Update',
      description,
      color: 0x38bdf8,
      footer: context.batchId
        ? `FICTIONAL AXOLOSINT MARKET SIMULATION • Batch ${context.batchId}`
        : 'FICTIONAL AXOLOSINT MARKET SIMULATION • Prices update every 30 minutes',
    }).build();
    embedBuilt.embeds[0].setImage('attachment://axo-stock-news.png');
    embedBuilt.files.push(banner);

    return channel.send({
      ...embedBuilt,
      ...(context.batchId ? { nonce: context.batchId, enforceNonce: true } : {}),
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
