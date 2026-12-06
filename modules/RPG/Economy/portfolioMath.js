import { round1 } from '../Profile/profileService.js';

const finite = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

const money = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCurrency(value) {
  return `AX$${money.format(finite(value))}`;
}

export function formatSignedCurrency(value) {
  const amount = finite(value);
  if (amount === 0) return formatCurrency(0);
  return `${amount > 0 ? '+' : '-'}AX$${money.format(Math.abs(amount))}`;
}

export function formatPercentage(value) {
  const amount = finite(value);
  if (amount === 0) return '0.00%';
  return `${amount > 0 ? '+' : '-'}${Math.abs(amount).toFixed(2)}%`;
}

export function formatCompactCurrency(value) {
  const amount = finite(value);
  const abs = Math.abs(amount);
  const units = abs >= 1e9
    ? [1e9, 'B']
    : abs >= 1e6
      ? [1e6, 'M']
      : abs >= 1e3
        ? [1e3, 'K']
        : null;
  if (!units) return formatCurrency(amount);
  const [divisor, suffix] = units;
  const compact = (abs / divisor).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  return `${amount < 0 ? '-' : ''}AX$${compact}${suffix}`;
}

export function calculatePortfolio(stocks, profile, stockEdgePct = 0) {
  const holdings = profile?.portfolio || {};
  const costMap = profile?.portfolioCost || {};
  const sellFactor = Math.min(1, 0.95 + (finite(stockEdgePct) / 100) * 0.25);

  const positions = stocks.flatMap((stock) => {
    const quantity = finite(holdings[stock.ticker]);
    if (quantity <= 0) return [];

    const costBasis = round1(finite(costMap[stock.ticker] ?? quantity * finite(stock.price)));
    const currentPrice = finite(stock.price);
    const marketValue = round1(quantity * currentPrice);
    const pnl = round1(marketValue - costBasis);
    const pnlPct = costBasis > 0 ? round1((pnl / costBasis) * 100) : 0;

    return [{
      ticker: stock.ticker,
      name: stock.name,
      quantity,
      currentPrice,
      averageBuy: quantity > 0 ? round1(costBasis / quantity) : 0,
      marketValue,
      costBasis,
      pnl,
      pnlPct,
      estimatedSellPayout: round1(marketValue * sellFactor),
    }];
  });

  const wallet = round1(finite(profile?.wallet));
  const holdingsValue = round1(positions.reduce((sum, position) => sum + position.marketValue, 0));
  const totalEquity = round1(wallet + holdingsValue);
  const costBasis = round1(positions.reduce((sum, position) => sum + position.costBasis, 0));
  const unrealizedPnl = round1(holdingsValue - costBasis);
  const unrealizedPnlPct = costBasis > 0 ? round1((unrealizedPnl / costBasis) * 100) : 0;
  const estimatedSellPayout = round1(positions.reduce((sum, position) => sum + position.estimatedSellPayout, 0));

  return {
    positions,
    wallet,
    holdingsValue,
    totalEquity,
    costBasis,
    unrealizedPnl,
    unrealizedPnlPct,
    estimatedSellPayout,
    sellFactor,
  };
}
