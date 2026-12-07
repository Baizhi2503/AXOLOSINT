import { EVENT_SEVERITY_RANGES } from './marketEventData.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const TAX_RATE = 0.21;
const INTEREST_RATE = 0.045;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const round1 = (value) => Math.round(finite(value) * 10) / 10;

const SECTOR_ASSET_MULTIPLE = Object.freeze({
  AI: 0.55, Cybersecurity: 0.55, 'Security Research': 0.45, 'Threat Intelligence': 0.55,
  Cryptography: 0.6, 'Network Security': 0.65, 'Security Analytics': 0.6,
  'Application Security': 0.45, Networking: 0.9, 'Digital Forensics': 0.8,
  Defence: 1.2, Aerospace: 1.8, Robotics: 1.1, Semiconductors: 1.7,
  Energy: 2.0, Fintech: 0.8,
});
const SECTOR_CAPEX = Object.freeze({
  AI: 0.035, Cybersecurity: 0.025, 'Security Research': 0.025, 'Threat Intelligence': 0.03,
  Cryptography: 0.03, 'Network Security': 0.04, 'Security Analytics': 0.035,
  'Application Security': 0.025, Networking: 0.08, 'Digital Forensics': 0.07,
  Defence: 0.11, Aerospace: 0.18, Robotics: 0.12, Semiconductors: 0.2,
  Energy: 0.22, Fintech: 0.04,
});
const FAIR_MULTIPLES = Object.freeze({
  AI: [24, 2.8, 4.2], Cybersecurity: [20, 2.6, 4], 'Security Research': [22, 2.5, 4.2],
  'Threat Intelligence': [19, 2.3, 3.6], Cryptography: [21, 2.4, 3.8],
  'Network Security': [18, 2.1, 3.2], 'Security Analytics': [20, 2.4, 3.8],
  'Application Security': [22, 2.5, 4.3], Networking: [17, 1.8, 2.5],
  'Digital Forensics': [17, 1.9, 2.8], Defence: [15, 1.8, 2], Aerospace: [17, 2.1, 2.7],
  Robotics: [22, 2.5, 4], Semiconductors: [22, 2.7, 4.5], Energy: [13, 1.5, 1.6],
  Fintech: [19, 2.2, 3.2],
});

function stableUnit(text, salt = '') {
  let hash = 2166136261;
  for (const char of `${text}|${salt}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0x1_0000_0000;
}

function quarterParts(date) {
  const d = new Date(date);
  const year = d.getUTCFullYear();
  const quarter = Math.floor(d.getUTCMonth() / 3) + 1;
  return { year, quarter };
}

function periodId(year, quarter) {
  return `FY${year}Q${quarter}`;
}

function nextPeriod(year, quarter) {
  return quarter === 4 ? { year: year + 1, quarter: 1 } : { year, quarter: quarter + 1 };
}

function releaseOffsetDays(ticker) {
  return Math.floor(stableUnit(ticker, 'earnings-release-offset') * 30);
}

export function getNextEarningsSchedule(ticker, now = Date.now(), afterPeriodId = null) {
  let { year, quarter } = afterPeriodId
    ? (() => {
      const match = /^FY(\d{4})Q([1-4])$/.exec(afterPeriodId);
      if (!match) return quarterParts(now);
      return nextPeriod(Number(match[1]), Number(match[2]));
    })()
    : quarterParts(now);
  const offset = releaseOffsetDays(ticker);
  let id = periodId(year, quarter);
  let releaseAt = Date.UTC(year, quarter * 3, 1) + offset * DAY_MS + 9 * HOUR_MS;
  if (!afterPeriodId) {
    while (releaseAt <= now) {
      ({ year, quarter } = nextPeriod(year, quarter));
      id = periodId(year, quarter);
      releaseAt = Date.UTC(year, quarter * 3, 1) + offset * DAY_MS + 9 * HOUR_MS;
    }
  }
  return { periodId: id, releaseAt: new Date(releaseAt), releaseOffsetDays: offset };
}

function statementForQuarter(revenue, operatingMargin, debt, sharesOutstanding) {
  const operatingExpenses = Math.max(0, revenue * (1 - operatingMargin));
  const operatingProfit = revenue - operatingExpenses;
  const interestExpense = Math.max(0, debt * INTEREST_RATE / 4);
  const pretaxProfit = operatingProfit - interestExpense;
  const taxExpense = Math.max(0, pretaxProfit * TAX_RATE);
  const netProfit = pretaxProfit - taxExpense;
  return {
    revenue: round1(revenue),
    operatingExpenses: round1(operatingExpenses),
    operatingProfit: round1(operatingProfit),
    interestExpense: round1(interestExpense),
    taxExpense: round1(taxExpense),
    netProfit: round1(netProfit),
    eps: round1(netProfit / Math.max(1, sharesOutstanding)),
    operatingMarginPct: round1(operatingProfit / Math.max(1, revenue) * 100),
    netMarginPct: round1(netProfit / Math.max(1, revenue) * 100),
  };
}

function scoreFinancials({ annualRevenue, operatingMarginPct, annualGrowthPct, cash, debt, operatingExpenses, confidence, reputation }) {
  const monthlyExpenses = Math.max(1, operatingExpenses / 12);
  const cashRunway = cash / monthlyExpenses;
  const debtRatio = debt / Math.max(1, annualRevenue);
  const marginScore = clamp(50 + operatingMarginPct * 1.5, 0, 100);
  const growthScore = clamp(50 + annualGrowthPct * 0.8, 0, 100);
  const liquidityScore = clamp(cashRunway * 5, 0, 100);
  const leverageScore = clamp(100 - debtRatio * 100, 0, 100);
  const financialHealthScore = round1(
    marginScore * 0.25 + growthScore * 0.2 + liquidityScore * 0.25 + leverageScore * 0.3
  );
  const riskScore = round1(clamp(
    (100 - liquidityScore) * 0.3 + (100 - leverageScore) * 0.3 +
    (operatingMarginPct < 0 ? 70 : Math.max(0, 20 - operatingMarginPct) * 2) * 0.25 +
    (annualGrowthPct < 0 ? Math.min(100, Math.abs(annualGrowthPct) * 3) : 0) * 0.15,
    0, 100
  ));
  const qualityScore = round1(
    financialHealthScore * 0.4 + growthScore * 0.15 + confidence * 0.2 + reputation * 0.1 + (100 - riskScore) * 0.15
  );
  const analystRating = qualityScore >= 78 ? 'Strong Buy'
    : qualityScore >= 62 ? 'Buy'
      : qualityScore >= 43 ? 'Hold'
        : qualityScore >= 27 ? 'Sell' : 'Strong Sell';
  return { financialHealthScore, riskScore, qualityScore, analystRating, cashRunwayMonths: round1(cashRunway) };
}

export function createInitialFundamentals(company, seed, now = Date.now()) {
  const annualRevenue = finite(seed.annualRevenueB) * 1_000_000_000;
  const operatingMargin = finite(seed.operatingMarginPct) / 100;
  const annualOperatingExpenses = annualRevenue * (1 - operatingMargin);
  const debt = annualRevenue * finite(seed.debtToRevenue);
  const cash = annualOperatingExpenses / 12 * finite(seed.cashRunwayMonths);
  const assetMultiple = SECTOR_ASSET_MULTIPLE[company.sector] || 0.8;
  const otherAssets = annualRevenue * assetMultiple;
  const otherLiabilities = annualRevenue * 0.08;
  const totalAssets = cash + otherAssets;
  const equity = totalAssets - debt - otherLiabilities;
  const sharesOutstanding = finite(seed.sharesM) * 1_000_000;
  const quarterly = statementForQuarter(annualRevenue / 4, operatingMargin, debt, sharesOutstanding);
  const annualizedNetProfit = quarterly.netProfit * 4;
  const confidence = round1(clamp(50 + operatingMargin * 100 + finite(seed.annualGrowthPct) * 0.45 - finite(seed.debtToRevenue) * 15, 15, 90));
  const reputation = round1(clamp(55 + operatingMargin * 55 - finite(seed.debtToRevenue) * 12, 20, 90));
  const scores = scoreFinancials({
    annualRevenue,
    operatingMarginPct: seed.operatingMarginPct,
    annualGrowthPct: seed.annualGrowthPct,
    cash,
    debt,
    operatingExpenses: annualOperatingExpenses,
    confidence,
    reputation,
  });
  const schedule = getNextEarningsSchedule(company.ticker, now);
  const seedQuarters = Array.from({ length: 4 }, (_, index) => ({
    periodId: `seed-${company.ticker}-${index + 1}`,
    revenue: quarterly.revenue,
    operatingProfit: quarterly.operatingProfit,
    netProfit: quarterly.netProfit,
    eps: quarterly.eps,
    operatingMarginPct: quarterly.operatingMarginPct,
  }));
  return {
    _id: company.ticker,
    schemaVersion: 1,
    ticker: company.ticker,
    companyName: company.name,
    sector: company.sector,
    seedProfile: {
      annualRevenue,
      operatingMarginPct: finite(seed.operatingMarginPct),
      annualGrowthPct: finite(seed.annualGrowthPct),
      cashRunwayMonths: finite(seed.cashRunwayMonths),
      debtToRevenue: finite(seed.debtToRevenue),
      sharesOutstanding,
      assetMultiple,
    },
    currentQuarter: { periodId: null, ...quarterly },
    balance: {
      cash: round1(cash),
      otherAssets: round1(otherAssets),
      debt: round1(debt),
      otherLiabilities: round1(otherLiabilities),
      totalAssets: round1(totalAssets),
      totalLiabilities: round1(debt + otherLiabilities),
      equity: round1(equity),
    },
    trailingQuarters: seedQuarters,
    ttm: {
      revenue: round1(annualRevenue),
      operatingExpenses: round1(annualOperatingExpenses),
      operatingProfit: round1(annualRevenue * operatingMargin),
      netProfit: round1(annualizedNetProfit),
      eps: round1(annualizedNetProfit / Math.max(1, sharesOutstanding)),
      revenueGrowthPct: finite(seed.annualGrowthPct),
      operatingMarginPct: finite(seed.operatingMarginPct),
    },
    guidance: {
      nextPeriodId: schedule.periodId,
      revenueGrowthPct: finite(seed.annualGrowthPct),
      expectedRevenue: round1(annualRevenue / 4),
      expectedEps: quarterly.eps,
      issuedAt: new Date(now),
    },
    nextPeriodId: schedule.periodId,
    nextReportAt: schedule.releaseAt,
    investor: { confidence, reputation, analystRating: scores.analystRating, updatedAt: new Date(now) },
    scores,
    valuation: { asOf: new Date(now) },
    updatedAt: new Date(now),
  };
}

function surpriseSeverity(score) {
  const strength = Math.abs(score);
  if (strength < 0.05) return null;
  if (strength < 0.15) return { severity: 'minor', lower: 0.05, upper: 0.15 };
  if (strength < 0.3) return { severity: 'moderate', lower: 0.15, upper: 0.3 };
  if (strength < 0.5) return { severity: 'major', lower: 0.3, upper: 0.5 };
  return { severity: 'critical', lower: 0.5, upper: 1 };
}

function eventImpactFromSurprise(score, band) {
  if (!band) return 0;
  const [min, max] = EVENT_SEVERITY_RANGES[band.severity];
  const progress = clamp((Math.abs(score) - band.lower) / Math.max(0.0001, band.upper - band.lower), 0, 1);
  return Math.sign(score) * (min + (max - min) * progress);
}

export function createEarningsReport(fundamentals, now = Date.now()) {
  const periodId = fundamentals.nextPeriodId;
  const ticker = fundamentals.ticker;
  const profile = fundamentals.seedProfile;
  const previous = fundamentals.currentQuarter;
  const previousRevenue = Math.max(1, finite(previous?.revenue, profile.annualRevenue / 4));
  const priorMargin = finite(previous?.operatingMarginPct, profile.operatingMarginPct) / 100;
  const growth = finite(fundamentals.guidance?.revenueGrowthPct, profile.annualGrowthPct) / 100;
  const expectedRevenue = previousRevenue * Math.pow(Math.max(0.05, 1 + growth), 0.25);
  const expectedStatement = statementForQuarter(expectedRevenue, priorMargin, fundamentals.balance.debt, profile.sharesOutstanding);
  const revenueShock = (stableUnit(ticker, `${periodId}:revenue`) - 0.5) * 0.08;
  const marginShock = (stableUnit(ticker, `${periodId}:margin`) - 0.5) * 0.04;
  const actualRevenue = expectedRevenue * (1 + revenueShock);
  const actualMargin = clamp(priorMargin + marginShock, -0.5, 0.55);
  const actual = statementForQuarter(actualRevenue, actualMargin, fundamentals.balance.debt, profile.sharesOutstanding);
  const revenueSurprisePct = (actual.revenue - expectedStatement.revenue) / Math.max(1, Math.abs(expectedStatement.revenue));
  const epsSurprisePct = clamp(
    (actual.eps - expectedStatement.eps) / Math.max(0.05, Math.abs(expectedStatement.eps)), -1, 1
  );
  const compositeSurprise = clamp(epsSurprisePct * 0.6 + revenueSurprisePct * 0.4, -1, 1);
  const band = surpriseSeverity(compositeSurprise);
  const severity = band?.severity || null;
  const direction = compositeSurprise > 0 ? 'positive' : compositeSurprise < 0 ? 'negative' : 'neutral';
  const impact = eventImpactFromSurprise(compositeSurprise, band);
  const revenueAnnualizedGrowthPct = (Math.pow(Math.max(0.01, actual.revenue / previousRevenue), 4) - 1) * 100;
  const updatedGrowthPct = clamp(profile.annualGrowthPct * 0.8 + revenueAnnualizedGrowthPct * 0.2, -80, 200);
  const confidence = round1(clamp(
    fundamentals.investor.confidence * 0.9 + 5 + compositeSurprise * 10, 0, 100
  ));
  const reputation = round1(clamp(
    fundamentals.investor.reputation * 0.97 + (50 + compositeSurprise * 25) * 0.03, 0, 100
  ));
  const capex = actual.revenue * (SECTOR_CAPEX[fundamentals.sector] || 0.06);
  const debtPaydown = Math.min(fundamentals.balance.debt, fundamentals.balance.debt * 0.01);
  const cashBeforeFinancing = fundamentals.balance.cash + actual.netProfit - capex - debtPaydown;
  const minimumCash = Math.max(0, actual.operatingExpenses / 3);
  const newDebt = Math.max(0, minimumCash - cashBeforeFinancing);
  const balance = {
    cash: round1(cashBeforeFinancing + newDebt),
    otherAssets: round1(fundamentals.balance.otherAssets + capex),
    debt: round1(fundamentals.balance.debt - debtPaydown + newDebt),
    otherLiabilities: fundamentals.balance.otherLiabilities,
  };
  balance.totalAssets = round1(balance.cash + balance.otherAssets);
  balance.totalLiabilities = round1(balance.debt + balance.otherLiabilities);
  balance.equity = round1(fundamentals.balance.equity + actual.netProfit);
  const trailingQuarters = [...(fundamentals.trailingQuarters || []), { periodId, ...actual }].slice(-4);
  const ttm = {
    revenue: round1(trailingQuarters.reduce((sum, q) => sum + finite(q.revenue), 0)),
    operatingExpenses: round1(trailingQuarters.reduce((sum, q) => sum + finite(q.operatingExpenses), 0)),
    operatingProfit: round1(trailingQuarters.reduce((sum, q) => sum + finite(q.operatingProfit), 0)),
    netProfit: round1(trailingQuarters.reduce((sum, q) => sum + finite(q.netProfit), 0)),
    eps: round1(trailingQuarters.reduce((sum, q) => sum + finite(q.eps), 0)),
    revenueGrowthPct: round1(revenueAnnualizedGrowthPct),
    operatingMarginPct: round1(trailingQuarters.reduce((sum, q) => sum + finite(q.operatingProfit), 0) /
      Math.max(1, trailingQuarters.reduce((sum, q) => sum + finite(q.revenue), 0)) * 100),
  };
  const nextSchedule = getNextEarningsSchedule(ticker, now, periodId);
  const nextFundamentals = {
    ...fundamentals,
    seedProfile: { ...profile, annualGrowthPct: round1(updatedGrowthPct) },
    currentQuarter: { periodId, ...actual },
    balance,
    trailingQuarters,
    ttm,
    guidance: {
      nextPeriodId: nextSchedule.periodId,
      revenueGrowthPct: round1(updatedGrowthPct),
      expectedRevenue: round1(actual.revenue * Math.pow(Math.max(0.05, 1 + updatedGrowthPct / 100), 0.25)),
      expectedEps: round1(actual.eps * (1 + updatedGrowthPct / 400)),
      issuedAt: new Date(now),
    },
    nextPeriodId: nextSchedule.periodId,
    nextReportAt: nextSchedule.releaseAt,
    investor: { confidence, reputation, analystRating: 'Hold', updatedAt: new Date(now) },
    updatedAt: new Date(now),
  };
  const scores = scoreFinancials({
    annualRevenue: ttm.revenue,
    operatingMarginPct: ttm.operatingMarginPct,
    annualGrowthPct: ttm.revenueGrowthPct,
    cash: balance.cash,
    debt: balance.debt,
    operatingExpenses: ttm.operatingExpenses,
    confidence,
    reputation,
  });
  nextFundamentals.scores = scores;
  nextFundamentals.investor.analystRating = scores.analystRating;
  const reportId = `${ticker}:${periodId}`;
  const report = {
    _id: reportId,
    schemaVersion: 1,
    reportId,
    ticker,
    companyName: fundamentals.companyName,
    sector: fundamentals.sector,
    periodId,
    scheduledAt: fundamentals.nextReportAt,
    reportedAt: new Date(now),
    status: 'reported',
    expected: {
      revenue: round1(expectedStatement.revenue),
      eps: expectedStatement.eps,
    },
    actual,
    surprise: {
      revenuePct: round1(revenueSurprisePct * 100),
      epsPct: round1(epsSurprisePct * 100),
      compositePct: round1(compositeSurprise * 100),
      direction,
      severity,
      impact: round1(impact * 10000) / 10000,
    },
    guidance: nextFundamentals.guidance,
    announcement: {
      status: 'pending',
      attempts: 0,
      retryAt: null,
      batchId: null,
      messageId: null,
      claimedUntil: null,
    },
  };
  return { report, nextFundamentals };
}

export function calculateValuation(fundamentals, price) {
  if (!fundamentals) return null;
  const marketPrice = Math.max(0, finite(price));
  const shares = Math.max(1, finite(fundamentals.seedProfile?.sharesOutstanding));
  const revenue = finite(fundamentals.ttm?.revenue);
  const eps = finite(fundamentals.ttm?.eps);
  const bookValuePerShare = finite(fundamentals.balance?.equity) / shares;
  const revenuePerShare = revenue / shares;
  const [fairPE, fairPB, fairPS] = FAIR_MULTIPLES[fundamentals.sector] || [18, 2, 2.5];
  const peRatio = eps > 0 ? marketPrice / eps : null;
  const pbRatio = bookValuePerShare > 0 ? marketPrice / bookValuePerShare : null;
  const candidates = [
    { value: eps > 0 ? eps * fairPE : null, weight: 0.5 },
    { value: bookValuePerShare > 0 ? bookValuePerShare * fairPB : null, weight: 0.3 },
    { value: revenuePerShare > 0 ? revenuePerShare * fairPS : null, weight: 0.2 },
  ].filter((candidate) => Number.isFinite(candidate.value) && candidate.value > 0);
  const totalWeight = candidates.reduce((sum, candidate) => sum + candidate.weight, 0);
  const intrinsicValue = totalWeight
    ? round1(candidates.reduce((sum, candidate) => sum + candidate.value * candidate.weight, 0) / totalWeight)
    : null;
  const valueGapPct = intrinsicValue && marketPrice > 0 ? ((intrinsicValue - marketPrice) / marketPrice) * 100 : null;
  const classification = valueGapPct === null ? 'unavailable'
    : valueGapPct > 15 ? 'undervalued'
      : valueGapPct < -15 ? 'overvalued' : 'near fair value';
  return {
    eps: round1(eps),
    peRatio: peRatio === null ? null : round1(peRatio),
    bookValuePerShare: round1(bookValuePerShare),
    pbRatio: pbRatio === null ? null : round1(pbRatio),
    revenuePerShare: round1(revenuePerShare),
    intrinsicValue,
    valueGapPct: valueGapPct === null ? null : round1(valueGapPct),
    classification,
    fairMultiples: { pe: fairPE, pb: fairPB, ps: fairPS },
  };
}

export function calculateFundamentalReturn(fundamentals, price) {
  if (!fundamentals?.scores) return 0;
  const qualityTerm = (finite(fundamentals.scores.qualityScore, 50) - 50) * 0.000015;
  const valuation = calculateValuation(fundamentals, price);
  const valuationGap = valuation?.valueGapPct === null || valuation?.valueGapPct === undefined
    ? 0 : clamp(valuation.valueGapPct / 100, -0.5, 0.5);
  return clamp(qualityTerm + valuationGap * 0.0005, -0.001, 0.001);
}
