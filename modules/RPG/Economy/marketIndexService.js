import { AttachmentBuilder } from 'discord.js';
import { createHash } from 'node:crypto';
import { BaseEmbed } from '../../../core/embed.js';
import { STOCK_COMPANIES } from './economyData.js';
import { AxoseChartRenderer } from './axoseChartRenderer.js';
import {
  advanceIndexState,
  createIndexCandle,
  createInitialIndexState,
  normalizeIndexConstituents,
} from './marketIndexMath.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const PUBLICATION_CLAIM_MS = 12 * 60 * 1000;
const RETRY_DELAY_MS = 2 * 60 * 1000;
const INDEX_INTERVAL = '30m';
const COMPOSITE_ID = 'AXOSE';
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const round2 = (value) => Math.round(finite(value) * 100) / 100;
const sectorIndexId = (sector) => `AXOSE-SECTOR-${String(sector).toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`;

function dailyMetrics(series, now) {
  if (!series.length) return { dailyChange: null, dailyChangePct: null, coverageMs: 0 };
  const cutoff = now - DAY_MS;
  const base = [...series].reverse().find((point) => new Date(point.timestamp).getTime() <= cutoff) || series[0];
  const current = series.at(-1);
  const coverageMs = Math.max(0, new Date(current.timestamp).getTime() - new Date(base.timestamp).getTime());
  const delta = Number(current.close) - Number(base.close);
  return {
    dailyChange: round2(delta),
    dailyChangePct: Number(base.close) > 0 ? round2(delta / Number(base.close) * 100) : null,
    coverageMs,
  };
}

export class MarketIndexService {
  #db;
  #client = null;
  #dispatchPromise = null;

  constructor(db) {
    this.#db = db;
  }

  async init() {
    const stateCol = this.#db.collection('market_indices');
    const candleCol = this.#db.collection('market_index_candles');
    const publications = this.#db.collection('market_index_publications');
    await stateCol.createIndex({ symbol: 1 }, { unique: true, name: 'market_index_symbol_unique' });
    await candleCol.createIndex(
      { indexId: 1, interval: 1, timestamp: 1 },
      { unique: true, name: 'index_interval_timestamp_unique' }
    );
    await candleCol.createIndex({ timestamp: -1 }, { name: 'index_candles_recent' });
    await publications.createIndex({ tickKey: 1 }, { unique: true, name: 'index_publication_tick_unique' });
    await publications.createIndex({ status: 1, retryAt: 1, tickKey: 1 }, { name: 'index_publication_pending' });

    const marketState = await this.#db.collection('market_state').findOne({ _id: 'global' });
    if (marketState?.pendingTick) return;
    const constituents = await this.#getConstituents();
    const baseDate = new Date();
    for (const definition of this.#definitions(constituents)) {
      const initial = createInitialIndexState({ ...definition, baseDate });
      if (!initial) continue;
      await stateCol.updateOne({ _id: initial._id }, { $setOnInsert: initial }, { upsert: true });
    }
  }

  setClient(client) {
    this.#client = client;
  }

  async #getConstituents() {
    const tickers = STOCK_COMPANIES.map((company) => company.ticker);
    const [stocks, fundamentals] = await Promise.all([
      this.#db.collection('stocks').find({ ticker: { $in: tickers } }).toArray(),
      this.#db.collection('company_fundamentals').find({ ticker: { $in: tickers } }).toArray(),
    ]);
    const metadata = new Map(STOCK_COMPANIES.map((company) => [company.ticker, company]));
    return normalizeIndexConstituents(stocks.map((stock) => ({ ...metadata.get(stock.ticker), ...stock })), fundamentals);
  }

  #definitions(constituents) {
    const sectors = [...new Set(constituents.map((item) => item.sector))].sort((a, b) => a.localeCompare(b));
    return [
      { indexId: COMPOSITE_ID, symbol: 'AXOSE', indexType: 'composite', sector: null, constituents },
      ...sectors.map((sector) => ({
        indexId: sectorIndexId(sector),
        symbol: `AXOSE ${sector}`,
        indexType: 'sector',
        sector,
        constituents: constituents.filter((item) => item.sector === sector),
      })),
    ];
  }

  async recordCompletedTick(tickKey, marketMetadata = {}) {
    const constituents = await this.#getConstituents();
    const states = this.#db.collection('market_indices');
    const candles = this.#db.collection('market_index_candles');
    for (const definition of this.#definitions(constituents)) {
      if (!definition.constituents.length) continue;
      let current = await states.findOne({ _id: definition.indexId });
      if (!current) {
        const initial = createInitialIndexState({ ...definition, baseDate: new Date(tickKey) });
        if (!initial) continue;
        await states.updateOne({ _id: initial._id }, { $setOnInsert: initial }, { upsert: true });
        current = await states.findOne({ _id: definition.indexId });
      }
      if (!current || Number(current.lastTickKey || 0) >= Number(tickKey)) continue;
      const next = advanceIndexState(current, definition.constituents, tickKey, marketMetadata);
      if (!next) continue;
      const candle = createIndexCandle(current, next, tickKey);
      await candles.updateOne(
        { indexId: definition.indexId, interval: INDEX_INTERVAL, timestamp: candle.timestamp },
        { $setOnInsert: candle },
        { upsert: true }
      );
      const stateUpdate = { ...next };
      delete stateUpdate._id;
      await states.updateOne(
        { _id: definition.indexId, lastTickKey: Number(current.lastTickKey || 0) },
        { $set: stateUpdate }
      );
    }

    const [latestStocks, latestSectors] = await Promise.all([
      this.#db.collection('stocks').find({ ticker: { $in: STOCK_COMPANIES.map((company) => company.ticker) } }).toArray(),
      states.find({ indexType: 'sector' }).toArray(),
    ]);
    const validStocks = latestStocks.filter((stock) => Number(stock.price) > 0 && Number.isFinite(Number(stock.price)));
    const advancing = validStocks.filter((stock) => Number(stock.changePct || 0) > 0).length;
    const declining = validStocks.filter((stock) => Number(stock.changePct || 0) < 0).length;
    const unchanged = validStocks.length - advancing - declining;
    const sectorMovers = latestSectors.filter((index) => Number(index.lastTickKey) === Number(tickKey))
      .sort((a, b) => Number(a.changePct || 0) - Number(b.changePct || 0));
    const publicationMarketMetadata = {
      ...marketMetadata,
      advancing,
      declining,
      unchanged,
      validConstituents: validStocks.length,
      bestSector: sectorMovers.at(-1)?.symbol || null,
      worstSector: sectorMovers[0]?.symbol || null,
    };
    await states.updateOne(
      { _id: COMPOSITE_ID, lastTickKey: Number(tickKey) },
      { $set: { marketMetadata: publicationMarketMetadata } }
    );
    await candles.updateOne(
      { indexId: COMPOSITE_ID, interval: INDEX_INTERVAL, timestamp: new Date(tickKey) },
      { $set: { marketMetadata: publicationMarketMetadata } }
    );

    const composite = await states.findOne({ _id: COMPOSITE_ID, lastTickKey: Number(tickKey) });
    if (!composite) return { tickKey, publicationId: null };
    const publicationId = `AXOSE-${tickKey}`;
    await this.#db.collection('market_index_publications').updateOne(
      { _id: publicationId },
      {
        $setOnInsert: {
          _id: publicationId,
          publicationId,
          indexId: COMPOSITE_ID,
          tickKey: Number(tickKey),
          status: 'pending',
          attempts: 0,
          retryAt: null,
          createdAt: new Date(tickKey),
        },
      },
      { upsert: true }
    );
    return { tickKey, publicationId };
  }

  async getIndex(indexId = COMPOSITE_ID) {
    return this.#db.collection('market_indices').findOne({ _id: indexId });
  }

  async getHistory(indexId = COMPOSITE_ID, { from = null, to = Date.now(), limit = 48 } = {}) {
    const filter = { indexId, interval: INDEX_INTERVAL, timestamp: { $lte: new Date(to) } };
    if (from !== null) filter.timestamp.$gte = new Date(from);
    const rows = await this.#db.collection('market_index_candles').find(filter)
      .sort({ timestamp: -1 })
      .limit(Math.max(1, Math.min(5000, Number(limit) || 48)))
      .toArray();
    return rows.reverse();
  }

  async renderHistoryChart(indexId = COMPOSITE_ID, tickKey = Date.now()) {
    const index = await this.getIndex(indexId);
    if (!index) return null;
    const series = await this.getHistory(indexId, { from: Number(tickKey) - DAY_MS, to: Number(tickKey), limit: 48 });
    const publicationId = `AXOSE-HISTORY-${indexId}-${tickKey}`;
    const buffer = await new AxoseChartRenderer().render({ index, series, tickKey, publicationId });
    return { index, series, buffer, publicationId };
  }

  async getAnalytics(now = Date.now()) {
    const [composite, stocks, sectorStates] = await Promise.all([
      this.getIndex(COMPOSITE_ID),
      this.#db.collection('stocks').find({ ticker: { $in: STOCK_COMPANIES.map((company) => company.ticker) } }).toArray(),
      this.#db.collection('market_indices').find({ indexType: 'sector' }).toArray(),
    ]);
    const validStocks = stocks.filter((stock) => Number.isFinite(Number(stock.price)) && Number(stock.price) > 0);
    const advancing = validStocks.filter((stock) => Number(stock.changePct || 0) > 0);
    const declining = validStocks.filter((stock) => Number(stock.changePct || 0) < 0);
    const unchanged = validStocks.filter((stock) => Number(stock.changePct || 0) === 0);
    const movers = (items, direction) => [...items]
      .sort((a, b) => (Number(b.changePct) - Number(a.changePct)) * direction)
      .slice(0, 5)
      .map((stock) => ({ ticker: stock.ticker, name: stock.name, price: Number(stock.price), changePct: Number(stock.changePct || 0) }));
    const compositeHistory = composite ? await this.getHistory(COMPOSITE_ID, { from: now - 50 * 60 * 60 * 1000, to: now, limit: 52 }) : [];
    const compositeDaily = dailyMetrics(compositeHistory, now);
    const sectors = await Promise.all(sectorStates.map(async (index) => {
      const history = await this.getHistory(index.indexId, { from: now - 50 * 60 * 60 * 1000, to: now, limit: 52 });
      return { ...index, ...dailyMetrics(history, now) };
    }));
    const sortedSectors = sectors.filter((item) => item.dailyChangePct !== null)
      .sort((a, b) => a.dailyChangePct - b.dailyChangePct);
    return {
      composite: composite ? { ...composite, dailyChange: compositeDaily.dailyChange, dailyChangePct: compositeDaily.dailyChangePct, coverageMs: compositeDaily.coverageMs } : null,
      breadth: {
        advancing: advancing.length,
        declining: declining.length,
        unchanged: unchanged.length,
        total: validStocks.length,
        netPct: validStocks.length ? round2((advancing.length - declining.length) / validStocks.length * 100) : null,
      },
      gainers: movers(advancing, 1),
      losers: movers(declining, -1),
      positiveContributors: (composite?.latestContributors || []).filter((item) => item.contribution > 0).slice(0, 5),
      negativeContributors: (composite?.latestContributors || []).filter((item) => item.contribution < 0).slice(-5).reverse(),
      sectors: sortedSectors,
      bestSector: sortedSectors.at(-1) || null,
      worstSector: sortedSectors[0] || null,
      historyCoverageMs: compositeDaily.coverageMs,
    };
  }

  async dispatchPending(client = this.#client) {
    if (!client || this.#dispatchPromise) return this.#dispatchPromise;
    this.#dispatchPromise = this.#dispatchOutbox(client).finally(() => { this.#dispatchPromise = null; });
    return this.#dispatchPromise;
  }

  async #dispatchOutbox(client) {
    const publications = this.#db.collection('market_index_publications');
    for (let count = 0; count < 3; count += 1) {
      const now = new Date();
      const token = createHash('sha256').update(`${process.pid}:${now.getTime()}:${Math.random()}`).digest('hex').slice(0, 24);
      const result = await publications.findOneAndUpdate(
        {
          $and: [
            { $or: [ { status: 'pending' }, { status: 'sending', claimedUntil: { $lte: now } } ] },
            { $or: [ { retryAt: { $exists: false } }, { retryAt: null }, { retryAt: { $lte: now } } ] },
          ],
        },
        {
          $set: { status: 'sending', claimToken: token, claimedUntil: new Date(now.getTime() + PUBLICATION_CLAIM_MS) },
          $inc: { attempts: 1 },
        },
        { sort: { tickKey: 1 }, returnDocument: 'after' }
      );
      const publication = result && 'value' in result ? result.value : result;
      if (!publication) return;
      try {
        await this.#publishOne(client, publication, token);
      } catch (error) {
        await publications.updateOne(
          { _id: publication._id, claimToken: token },
          {
            $set: { status: 'pending', retryAt: new Date(Date.now() + RETRY_DELAY_MS), lastError: error?.name || 'publication_failed' },
            $unset: { claimToken: '', claimedUntil: '' },
          }
        ).catch((saveError) => console.error('[AXOSE] Failed to release chart publication claim:', saveError));
        console.error(`[AXOSE] Publication ${publication.publicationId} failed and will retry:`, error);
        return;
      }
    }
  }

  async #publishOne(client, publication, token) {
    const channelId = process.env.STOCK_MARKET_CHANNEL_ID?.trim();
    if (!channelId) throw new Error('STOCK_MARKET_CHANNEL_ID is not configured.');
    const channel = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') throw new Error(`Configured market channel ${channelId} is unavailable or not sendable.`);

    const marker = `AXOSE-PUBLICATION:${publication.publicationId}`;
    if (channel.messages?.fetch) {
      const recent = await channel.messages.fetch({ limit: 100 }).catch(() => null);
      const messages = recent?.values ? [...recent.values()] : Array.isArray(recent) ? recent : [];
      const existing = messages.find((message) => message.embeds?.some((embed) => String(embed.footer?.text || '').includes(marker)));
      if (existing) {
        await this.#markPublicationSent(publication, token, existing.id);
        return;
      }
    }

    const latestIndex = await this.getIndex(COMPOSITE_ID);
    if (!latestIndex || Number(latestIndex.lastTickKey) < Number(publication.tickKey)) throw new Error('AXOSE index state is not persisted for this publication tick.');
    const history = await this.getHistory(COMPOSITE_ID, { from: Number(publication.tickKey) - DAY_MS, to: Number(publication.tickKey), limit: 48 });
    const tickCandle = history.at(-1);
    if (!tickCandle || Number(tickCandle.tickKey) !== Number(publication.tickKey)) throw new Error('AXOSE history is missing the publication tick candle.');
    const index = {
      ...latestIndex,
      currentValue: tickCandle.close,
      previousValue: tickCandle.open,
      absoluteChange: Number(tickCandle.close) - Number(tickCandle.open),
      changePct: tickCandle.changePct,
      constituentCount: tickCandle.constituentCount,
      marketMetadata: tickCandle.marketMetadata,
      lastTickKey: tickCandle.tickKey,
    };
    const chart = await new AxoseChartRenderer().render({ index, series: history, tickKey: publication.tickKey, publicationId: marker });
    const attachmentName = `axose-${publication.tickKey}.png`;
    const image = new AttachmentBuilder(chart, { name: attachmentName });
    const open = history[0]?.open ?? index.currentValue;
    const dailyChange = Number(index.currentValue) - Number(open);
    const dailyPct = Number(open) > 0 ? dailyChange / Number(open) * 100 : 0;
    const availableHours = history.length * 0.5;
    const sampleLabel = availableHours >= 24 ? '24-hour sample' : `${availableHours.toFixed(1)}h available sample`;
    const description = [
      `**AXOSE Composite:** ${Number(index.currentValue).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      `${sampleLabel}: ${dailyChange > 0 ? '+' : ''}${dailyChange.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${dailyPct > 0 ? '+' : ''}${dailyPct.toFixed(2)}%)`,
      `Advancers: ${index.marketMetadata?.advancing ?? '—'} • Decliners: ${index.marketMetadata?.declining ?? '—'} • Unchanged: ${index.marketMetadata?.unchanged ?? '—'}`,
      `Best sector: ${index.marketMetadata?.bestSector || '—'} • Worst sector: ${index.marketMetadata?.worstSector || '—'}`,
      `Tick ${publication.tickKey} • Fictional AXOLOSINT exchange index.`,
    ].join('\n');
    const embed = new BaseEmbed({ title: 'AXOSE — AXO Stock Exchange', description, color: dailyChange >= 0 ? 0x10b981 : 0xf43f5e, footer: marker }).build().embeds[0];
    embed.setImage(`attachment://${attachmentName}`);
    const message = await channel.send({ embeds: [embed], files: [image] });
    await this.#markPublicationSent(publication, token, message?.id || null);
  }

  async #markPublicationSent(publication, token, messageId) {
    await this.#db.collection('market_index_publications').updateOne(
      { _id: publication._id, claimToken: token },
      { $set: { status: 'sent', messageId, sentAt: new Date(), retryAt: null }, $unset: { claimToken: '', claimedUntil: '', lastError: '' } }
    );
  }
}

export { COMPOSITE_ID as AXOSE_COMPOSITE_ID, sectorIndexId as getSectorIndexId };
