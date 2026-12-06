const MAX_CONSTITUENT_WEIGHT = 0.15;
const BASE_INDEX_VALUE = 10_000;
const finite = (value) => Number.isFinite(Number(value)) ? Number(value) : null;
const round = (value, digits = 6) => {
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
};

export function normalizeIndexConstituents(stocks = [], fundamentals = []) {
  const fundamentalsByTicker = new Map(fundamentals.map((row) => [row.ticker, row]));
  return stocks.flatMap((stock) => {
    const price = finite(stock.price);
    const sharesOutstanding = finite(fundamentalsByTicker.get(stock.ticker)?.seedProfile?.sharesOutstanding);
    if (!stock.ticker || !stock.sector || price === null || price <= 0 || sharesOutstanding === null || sharesOutstanding <= 0) return [];
    const previousPrice = finite(stock.prevPrice);
    return [{ ticker: stock.ticker, name: stock.name || stock.ticker, sector: stock.sector, price, previousPrice, sharesOutstanding }];
  });
}

/**
 * Caps overweight names, then redistributes the remaining weight among uncapped names
 * in proportion to market cap until weights sum to one. For fewer than seven names,
 * 1 / constituentCount is the smallest feasible cap because a 15% cap cannot sum to 100%.
 */
export function calculateCappedWeights(constituents = [], requestedCap = MAX_CONSTITUENT_WEIGHT) {
  const eligible = constituents.map((item) => ({ ...item, marketCap: finite(item.price) * finite(item.sharesOutstanding) }))
    .filter((item) => item.marketCap > 0 && Number.isFinite(item.marketCap));
  if (!eligible.length) return { weights: {}, constituentCount: 0, effectiveCap: null, totalMarketCap: 0 };

  const totalMarketCap = eligible.reduce((sum, item) => sum + item.marketCap, 0);
  const effectiveCap = Math.max(Number(requestedCap), 1 / eligible.length);
  let active = [...eligible];
  let remainingWeight = 1;
  const weights = {};
  while (active.length) {
    const activeCap = active.reduce((sum, item) => sum + item.marketCap, 0);
    const newlyCapped = active.filter((item) => (item.marketCap / activeCap) * remainingWeight > effectiveCap + 1e-12);
    if (!newlyCapped.length) {
      for (const item of active) weights[item.ticker] = (item.marketCap / activeCap) * remainingWeight;
      break;
    }
    for (const item of newlyCapped) weights[item.ticker] = effectiveCap;
    const cappedTickers = new Set(newlyCapped.map((item) => item.ticker));
    remainingWeight -= newlyCapped.length * effectiveCap;
    active = active.filter((item) => !cappedTickers.has(item.ticker));
  }
  const weightTotal = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
  for (const ticker of Object.keys(weights)) weights[ticker] = round(weights[ticker] / weightTotal, 12);
  return { weights, constituentCount: eligible.length, effectiveCap, totalMarketCap };
}

export function createInitialIndexState({ indexId, symbol, indexType, sector = null, constituents, baseDate = new Date() }) {
  const capResult = calculateCappedWeights(constituents);
  if (!capResult.constituentCount || !capResult.totalMarketCap) return null;
  const adjustmentFactors = {};
  for (const item of constituents) {
    const weight = capResult.weights[item.ticker];
    if (weight) adjustmentFactors[item.ticker] = weight * capResult.totalMarketCap / (item.price * item.sharesOutstanding);
  }
  return {
    _id: indexId,
    schemaVersion: 1,
    indexId,
    symbol,
    name: indexType === 'composite' ? 'AXOSE Composite' : `AXOSE ${sector}`,
    indexType,
    sector,
    baseValue: BASE_INDEX_VALUE,
    baseDate: new Date(baseDate),
    currentValue: BASE_INDEX_VALUE,
    previousValue: BASE_INDEX_VALUE,
    absoluteChange: 0,
    changePct: 0,
    divisor: capResult.totalMarketCap / BASE_INDEX_VALUE,
    adjustmentFactors,
    weights: capResult.weights,
    constituentCount: capResult.constituentCount,
    effectiveWeightCap: capResult.effectiveCap,
    lastTickKey: 0,
    latestContributors: [],
    updatedAt: new Date(baseDate),
  };
}

export function advanceIndexState(state, constituents, tickKey, marketMetadata = {}) {
  if (!state || Number(state.lastTickKey) >= Number(tickKey)) return state;
  const valid = constituents.filter((item) => Number.isFinite(item.price) && item.price > 0 &&
    Number.isFinite(item.sharesOutstanding) && item.sharesOutstanding > 0);
  if (!valid.length) return null;

  const oldFactors = state.adjustmentFactors || {};
  const previousValue = finite(state.currentValue) || BASE_INDEX_VALUE;
  const previousDivisor = finite(state.divisor);
  let closeValue = previousValue;
  let continuityAdjustedDivisor = previousDivisor;
  const priceContributions = [];
  if (previousDivisor && previousDivisor > 0) {
    const adjustedMarketCap = valid.reduce((sum, item) => sum + item.price * item.sharesOutstanding * (oldFactors[item.ticker] || 0), 0);
    const previousAdjustedMarketCap = valid.reduce((sum, item) => {
      const factor = oldFactors[item.ticker] || 0;
      const priorPrice = finite(item.previousPrice);
      return sum + (priorPrice && priorPrice > 0 ? priorPrice : item.price) * item.sharesOutstanding * factor;
    }, 0);
    if (adjustedMarketCap > 0 && previousAdjustedMarketCap > 0) {
      continuityAdjustedDivisor = previousAdjustedMarketCap / previousValue;
      closeValue = adjustedMarketCap / continuityAdjustedDivisor;
    }
    if (previousAdjustedMarketCap > 0) {
      for (const item of valid) {
        const factor = oldFactors[item.ticker] || 0;
        const priorPrice = finite(item.previousPrice);
        const contribution = priorPrice && priorPrice > 0
          ? (item.price - priorPrice) * item.sharesOutstanding * factor / (continuityAdjustedDivisor || previousDivisor)
          : 0;
        priceContributions.push({ ticker: item.ticker, name: item.name, contribution: round(contribution, 4) });
      }
    }
  }

  const capResult = calculateCappedWeights(valid);
  if (!capResult.constituentCount) return null;
  const adjustmentFactors = {};
  for (const item of valid) {
    const weight = capResult.weights[item.ticker];
    if (weight) adjustmentFactors[item.ticker] = weight * capResult.totalMarketCap / (item.price * item.sharesOutstanding);
  }
  const adjustedClose = valid.reduce((sum, item) => sum + item.price * item.sharesOutstanding * adjustmentFactors[item.ticker], 0);
  const divisor = closeValue > 0 ? adjustedClose / closeValue : adjustedClose / BASE_INDEX_VALUE;
  const absoluteChange = closeValue - previousValue;
  const result = {
    ...state,
    currentValue: round(closeValue, 4),
    previousValue: round(previousValue, 4),
    absoluteChange: round(absoluteChange, 4),
    changePct: round(previousValue > 0 ? absoluteChange / previousValue * 100 : 0, 4),
    divisor,
    adjustmentFactors,
    weights: capResult.weights,
    constituentCount: capResult.constituentCount,
    effectiveWeightCap: capResult.effectiveCap,
    latestContributors: priceContributions.sort((a, b) => b.contribution - a.contribution),
    marketMetadata: structuredClone(marketMetadata),
    lastTickKey: Number(tickKey),
    updatedAt: new Date(tickKey),
  };
  return result;
}

export function createIndexCandle(previousState, nextState, tickKey) {
  const open = finite(previousState?.currentValue) || finite(nextState.currentValue) || BASE_INDEX_VALUE;
  const close = finite(nextState.currentValue) || open;
  return {
    indexId: nextState.indexId,
    symbol: nextState.symbol,
    name: nextState.name,
    indexType: nextState.indexType,
    ...(nextState.sector ? { sector: nextState.sector } : {}),
    interval: '30m',
    timestamp: new Date(tickKey),
    tickKey: Number(tickKey),
    open: round(open, 4),
    high: round(Math.max(open, close), 4),
    low: round(Math.min(open, close), 4),
    close: round(close, 4),
    changePct: round(open > 0 ? (close - open) / open * 100 : 0, 4),
    constituentCount: nextState.constituentCount,
    marketMetadata: structuredClone(nextState.marketMetadata || {}),
    weights: structuredClone(nextState.weights || {}),
    contributors: structuredClone(nextState.latestContributors || []),
  };
}

export const AXOSE_BASE_VALUE = BASE_INDEX_VALUE;
export const AXOSE_MAX_CONSTITUENT_WEIGHT = MAX_CONSTITUENT_WEIGHT;
