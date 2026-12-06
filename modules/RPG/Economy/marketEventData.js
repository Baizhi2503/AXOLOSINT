export const EVENT_SEVERITY_RANGES = Object.freeze({
  minor: [0.0025, 0.005],
  moderate: [0.005, 0.009],
  major: [0.009, 0.015],
  critical: [0.015, 0.0225],
});

export const EVENT_SEVERITY_PROBABILITIES = Object.freeze([
  ['minor', 0.085],
  ['moderate', 0.04],
  ['major', 0.0125],
  ['critical', 0.0025],
]);

export const EVENT_COOLDOWNS_MS = Object.freeze({
  companyTarget: 8 * 60 * 60 * 1000,
  categoryTarget: 24 * 60 * 60 * 1000,
  sectorTarget: 24 * 60 * 60 * 1000,
  marketTarget: 72 * 60 * 60 * 1000,
});

export const MAX_ACTIVE_EVENTS = 5;
export const MAX_EVENT_RETURN = 0.025;
export const EVENT_PRESSURE_FRACTION = 0.25;
export const EVENT_PRESSURE_DECAY = 0.65;
export const EVENT_PRESSURE_CAP_TICKS = 12;

const CYBER_SECTORS = [
  'Cybersecurity', 'Security Research', 'Threat Intelligence', 'Cryptography',
  'Network Security', 'Security Analytics', 'Application Security', 'Digital Forensics',
];
const TECHNOLOGY_SECTORS = ['AI', 'Robotics', 'Networking', 'Semiconductors'];
const CORPORATE_SECTORS = [
  ...CYBER_SECTORS, ...TECHNOLOGY_SECTORS, 'Defence', 'Aerospace', 'Energy', 'Fintech',
];

// Local deterministic copy. Values remain fictional and use only data attached to the target.
export const EVENT_CATALOG = Object.freeze([
  {
    category: 'data_breach', label: 'Data Breach', scopes: ['company'], sectors: CYBER_SECTORS,
    direction: 'negative',
    headline: '{name} reports a simulated security breach',
    article: 'A fictional incident report describes unauthorized access at {name}. The simulated market prices in response costs and customer-trust risk.',
  },
  {
    category: 'security_vulnerability', label: 'Security Vulnerability', scopes: ['company', 'sector'], sectors: CYBER_SECTORS,
    direction: 'negative',
    headline: 'Researchers disclose a simulated vulnerability affecting {name}',
    article: 'A fictional security advisory puts {name} under pressure while customers assess exposure and remediation timing.',
  },
  {
    category: 'security_patch', label: 'Security Patch', scopes: ['company', 'sector'], sectors: CYBER_SECTORS,
    direction: 'positive',
    headline: '{name} ships a simulated critical security patch',
    article: 'A fictional update from {name} resolves a high-priority issue and improves confidence in its response process.',
  },
  {
    category: 'ransomware_attack', label: 'Ransomware Attack', scopes: ['company'], sectors: CYBER_SECTORS,
    direction: 'negative',
    headline: '{name} faces a simulated ransomware disruption',
    article: 'A fictional incident disrupts operations at {name}; the simulated outlook reflects recovery costs and service uncertainty.',
  },
  {
    category: 'security_certification', label: 'Product Certification', scopes: ['company'], sectors: CYBER_SECTORS,
    direction: 'positive',
    headline: '{name} earns a simulated security certification',
    article: 'A fictional certification milestone gives {name} a stronger position in upcoming enterprise procurement reviews.',
  },
  {
    category: 'government_contract', label: 'Government Contract', scopes: ['company', 'sector'], sectors: ['Cybersecurity', 'Defence', 'Aerospace', 'Networking'],
    direction: 'positive',
    headline: '{name} wins a simulated government contract',
    article: 'A fictional procurement notice names {name} as a supplier, improving the simulated revenue outlook for the contract period.',
  },
  {
    category: 'contract_cancellation', label: 'Contract Cancellation', scopes: ['company', 'sector'], sectors: ['Cybersecurity', 'Defence', 'Aerospace', 'Networking', 'Energy'],
    direction: 'negative',
    headline: '{name} loses a simulated public-sector contract',
    article: 'A fictional procurement revision removes expected work from {name}; the simulated market weighs the revenue shortfall.',
  },
  {
    category: 'ai_breakthrough', label: 'AI Breakthrough', scopes: ['company', 'sector'], sectors: ['AI'],
    direction: 'positive',
    headline: '{name} demonstrates a simulated AI research breakthrough',
    article: 'A fictional research milestone improves the simulated commercialization outlook for {name}.',
  },
  {
    category: 'ai_regulation', label: 'AI Regulation', scopes: ['company', 'sector'], sectors: ['AI'],
    direction: 'negative',
    headline: 'New simulated AI rules weigh on {name}',
    article: 'A fictional regulatory proposal could add compliance work for {name}; the simulated market discounts near-term deployment plans.',
  },
  {
    category: 'product_launch', label: 'Product Launch', scopes: ['company'], sectors: CORPORATE_SECTORS,
    direction: 'positive',
    headline: '{name} launches a simulated new product',
    article: 'A fictional launch expands {name}’s addressable market and adds a positive simulated demand outlook.',
  },
  {
    category: 'failed_product_launch', label: 'Product Failure', scopes: ['company'], sectors: CORPORATE_SECTORS,
    direction: 'negative',
    headline: '{name} delays a simulated product launch',
    article: 'A fictional launch setback raises execution concerns for {name} and lowers the simulated near-term outlook.',
  },
  {
    category: 'quarterly_earnings', label: 'Quarterly Earnings', scopes: ['company'], sectors: CORPORATE_SECTORS,
    direction: 'either', format: 'ANALYST NOTE',
    headline: '{name} posts simulated {directionLabel} quarterly results',
    article: 'A fictional earnings release from {name} changes investor expectations; this analyst note reflects a {directionLabel} simulated outlook.',
    positiveHeadline: '{name} beats simulated quarterly expectations',
    negativeHeadline: '{name} misses simulated quarterly expectations',
    positiveArticle: 'A fictional earnings release from {name} improves the simulated outlook after stronger-than-expected results.',
    negativeArticle: 'A fictional earnings release from {name} weakens the simulated outlook after softer-than-expected results.',
  },
  {
    category: 'research_breakthrough', label: 'Research Breakthrough', scopes: ['company', 'sector'], sectors: CORPORATE_SECTORS,
    direction: 'positive',
    headline: '{name} reports a simulated research breakthrough',
    article: 'A fictional research milestone advances {name}’s roadmap and lifts the simulated long-term outlook.',
  },
  {
    category: 'lawsuit', label: 'Legal Action', scopes: ['company'], sectors: CORPORATE_SECTORS,
    direction: 'negative',
    headline: '{name} faces a simulated regulatory lawsuit',
    article: 'A fictional legal filing adds uncertainty for {name}; the simulated market factors in potential costs and delays.',
  },
  {
    category: 'leadership_change', label: 'Leadership Change', scopes: ['company'], sectors: CORPORATE_SECTORS,
    direction: 'either',
    headline: '{name} announces a simulated leadership change',
    article: 'A fictional executive transition at {name} shifts investor expectations and adds a {directionLabel} simulated outlook.',
    positiveHeadline: '{name} appoints a simulated turnaround leader',
    negativeHeadline: '{name} faces uncertainty after a simulated executive exit',
    positiveArticle: 'A fictional appointment at {name} improves confidence in its operating plan.',
    negativeArticle: 'A fictional executive departure at {name} raises questions about near-term execution.',
  },
  {
    category: 'infrastructure_investment', label: 'Infrastructure Investment', scopes: ['company', 'sector'], sectors: ['Networking', 'Energy', 'Aerospace', 'Semiconductors'],
    direction: 'positive',
    headline: '{name} receives a simulated infrastructure investment',
    article: 'A fictional investment expands capacity around {name} and supports its simulated growth outlook.',
  },
  {
    category: 'acquisition', label: 'Acquisition', scopes: ['company'], sectors: CORPORATE_SECTORS,
    direction: 'either',
    headline: '{name} announces a simulated acquisition update',
    article: 'A fictional acquisition update shifts expectations for {name}.',
    positiveHeadline: '{name} announces a simulated strategic acquisition',
    negativeHeadline: '{name} faces a simulated acquisition review',
    positiveArticle: 'A fictional acquisition expands {name}’s capabilities; the simulated outlook improves while integration begins.',
    negativeArticle: 'A fictional acquisition review raises financing and integration concerns for {name}.',
  },
  {
    category: 'financial_fraud_investigation', label: 'Fraud Investigation', scopes: ['company'], sectors: CORPORATE_SECTORS,
    direction: 'negative',
    headline: '{name} faces a simulated financial-fraud investigation',
    article: 'A fictional investigation creates reporting uncertainty for {name}; the simulated market prices in legal and confidence risks.',
  },
  {
    category: 'aerospace_mission', label: 'Aerospace Mission', scopes: ['company', 'sector'], sectors: ['Aerospace'],
    direction: 'either',
    headline: '{name} reports a simulated mission update',
    article: 'A fictional mission update changes expectations for {name}.',
    positiveHeadline: '{name} completes a simulated launch successfully',
    negativeHeadline: '{name} reports a simulated launch failure',
    positiveArticle: 'A fictional mission reaches its deployment target, improving the simulated outlook for {name}.',
    negativeArticle: 'A fictional launch failure delays planned work at {name} and raises recovery costs.',
  },
  {
    category: 'chip_manufacturing_breakthrough', label: 'Chip Manufacturing Breakthrough', scopes: ['company', 'sector'], sectors: ['Semiconductors'],
    direction: 'positive',
    headline: '{name} reports a simulated chip-manufacturing breakthrough',
    article: 'A fictional fabrication milestone improves expected yield and capacity for {name} in the AXOLOSINT simulation.',
  },
  {
    category: 'energy_grid_disruption', label: 'Energy Grid Disruption', scopes: ['company', 'sector'], sectors: ['Energy'],
    direction: 'negative',
    headline: 'A simulated grid disruption affects {name}',
    article: 'A fictional grid interruption creates delivery uncertainty for {name}; the simulated market weighs repair and supply costs.',
  },
  {
    category: 'renewable_technology_breakthrough', label: 'Renewable Technology Breakthrough', scopes: ['company', 'sector'], sectors: ['Energy'],
    direction: 'positive',
    headline: '{name} reports a simulated renewable-energy breakthrough',
    article: 'A fictional efficiency milestone improves the commercial outlook for {name} in the AXOLOSINT simulation.',
  },
  {
    category: 'production_shortage', label: 'Production Shortage', scopes: ['company', 'sector'], sectors: ['Semiconductors', 'Energy', 'Aerospace'],
    direction: 'negative',
    headline: 'A simulated supply shortage affects {name}',
    article: 'A fictional supply constraint slows production planning for {name}; the simulated market marks down delivery expectations.',
  },
  {
    category: 'global_technology_boom', label: 'Technology Boom', scopes: ['market'], direction: 'positive',
    headline: 'Simulated global technology demand accelerates',
    article: 'A fictional investment cycle lifts demand across the AXOLOSINT exchange and improves the broad simulated outlook.',
  },
  {
    category: 'global_technology_selloff', label: 'Technology Sell-Off', scopes: ['market'], direction: 'negative',
    headline: 'A simulated global technology sell-off hits the exchange',
    article: 'A fictional risk-off cycle weighs on companies across the AXOLOSINT exchange and lowers the broad simulated outlook.',
  },
  {
    category: 'global_cyber_crisis', label: 'Cyber Crisis', scopes: ['market'], direction: 'negative',
    headline: 'A simulated international cyber crisis unsettles markets',
    article: 'A fictional cross-industry incident raises risk across the AXOLOSINT exchange; all companies receive a bounded market-wide effect.',
  },
  {
    category: 'semiconductor_supply_crisis', label: 'Semiconductor Supply Crisis', scopes: ['market'], direction: 'negative',
    headline: 'A simulated semiconductor supply crisis pressures the exchange',
    article: 'A fictional supply shock increases cost and delivery concerns across technology markets in the AXOLOSINT simulation.',
  },
]);

const severityRank = Object.freeze({ minor: 1, moderate: 2, major: 3, critical: 4 });
const targetCooldown = (type) =>
  type === 'company' ? EVENT_COOLDOWNS_MS.companyTarget
    : type === 'sector' ? EVENT_COOLDOWNS_MS.sectorTarget
      : EVENT_COOLDOWNS_MS.marketTarget;
const slug = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const choose = (values, rng) => values[Math.floor(rng() * values.length)];
const isRecent = (event, now, duration) => now - new Date(event.createdAt || 0).getTime() < duration;

export function selectEventSeverity(rng = Math.random) {
  const roll = rng();
  let boundary = 0;
  for (const [severity, probability] of EVENT_SEVERITY_PROBABILITIES) {
    boundary += probability;
    if (roll < boundary) return severity;
  }
  return null;
}

export function getEventPressure(event, tickKey, intervalMs) {
  if (!event || event.eventSchemaVersion !== 1 || !Number.isFinite(Number(event.impact))) return 0;
  const appliedAt = Number(event.initialImpactAppliedTickKey);
  if (!Number.isFinite(appliedAt)) return 0;
  const ageTicks = Math.floor((tickKey - appliedAt) / intervalMs);
  const durationTicks = Math.min(EVENT_PRESSURE_CAP_TICKS, Math.max(0, Number(event.durationTicks) || 0));
  if (ageTicks < 1 || ageTicks >= durationTicks) return 0;
  return Number(event.impact) * EVENT_PRESSURE_FRACTION * Math.pow(EVENT_PRESSURE_DECAY, ageTicks - 1);
}

export function eventContributionForStock(event, stock, { initial = false, pressure = 0 } = {}) {
  if (!event || !stock) return 0;
  const effect = initial ? Number(event.impact || 0) : Number(pressure || 0);
  if (!Number.isFinite(effect)) return 0;
  if (event.targetType === 'company') return event.target === stock.ticker ? effect : 0;
  if (event.targetType === 'sector') return event.target === stock.sector ? effect * 0.15 : 0;
  if (event.targetType === 'market') return effect * 0.30;
  return 0;
}

export function applyConditionAlignment(eventContribution, conditionDrift) {
  const contribution = Number(eventContribution) || 0;
  const drift = Number(conditionDrift) || 0;
  const aligned = Math.sign(contribution) !== 0 && Math.sign(contribution) === Math.sign(drift);
  const opposed = Math.sign(contribution) !== 0 && Math.sign(drift) !== 0 && Math.sign(contribution) !== Math.sign(drift);
  const adjusted = contribution * (aligned ? 1.1 : opposed ? 0.9 : 1);
  return Math.max(-MAX_EVENT_RETURN, Math.min(MAX_EVENT_RETURN, adjusted));
}

export function calculateMarketReturn({ drift, sectorShock, sentimentReturn, companyNoise, eventImpact, fundamentalReturn = 0, maxTickMove }) {
  const combined = Number(drift || 0) + Number(sectorShock || 0) * 0.55 + Number(sentimentReturn || 0) +
    Number(companyNoise || 0) + Number(eventImpact || 0) + Number(fundamentalReturn || 0);
  const cap = Math.max(0, Number(maxTickMove) || 0);
  return Math.max(-cap, Math.min(cap, combined));
}

export function applyPriceFloorAndPrecision(currentPrice, marketReturn) {
  const rawPrice = Number(currentPrice) * (1 + Number(marketReturn || 0));
  return Math.max(10, Math.round(rawPrice * 10) / 10);
}

function candidatesFor(stocks) {
  return [
    ...stocks.map((stock) => ({ targetType: 'company', target: stock.ticker, name: stock.name, sector: stock.sector })),
    ...Array.from(new Set(stocks.map((stock) => stock.sector).filter(Boolean))).map((sector) => ({ targetType: 'sector', target: sector, name: sector, sector })),
    { targetType: 'market', target: 'market', name: 'the AXOLOSINT exchange', sector: null },
  ];
}

function eventConflicts(candidate, direction, severity, activeEvents, stocks) {
  if (activeEvents.some((event) => event.targetType === candidate.targetType && event.target === candidate.target)) return true;
  const candidateIsMajor = severityRank[severity] >= severityRank.major;
  const candidateTickers = candidate.targetType === 'company'
    ? new Set([candidate.target])
    : candidate.targetType === 'sector'
      ? new Set(stocks.filter((stock) => stock.sector === candidate.target).map((stock) => stock.ticker))
      : new Set(stocks.map((stock) => stock.ticker));
  return activeEvents.some((event) => {
    const activeIsMajor = (severityRank[event.severity] || 0) >= severityRank.major;
    if ((!candidateIsMajor && !activeIsMajor) || event.direction === direction) return false;
    const overlap = event.targetType === 'company'
      ? candidateTickers.has(event.target)
      : event.targetType === 'sector'
        ? stocks.some((stock) => candidateTickers.has(stock.ticker) && stock.sector === event.target)
        : candidateTickers.size > 0;
    return overlap;
  });
}

export function isEventCandidateAllowed({ candidate, definition, direction, severity, activeEvents, recentEvents, stocks, now }) {
  const window = targetCooldown(candidate.targetType);
  const activeTarget = activeEvents.some((event) => event.targetType === candidate.targetType && event.target === candidate.target);
  const recentTarget = recentEvents.some((event) =>
    event.targetType === candidate.targetType && event.target === candidate.target && isRecent(event, now, window)
  );
  const recentCategory = recentEvents.some((event) =>
    event.targetType === candidate.targetType && event.target === candidate.target && event.category === definition.category &&
      isRecent(event, now, EVENT_COOLDOWNS_MS.categoryTarget)
  );
  return !activeTarget && !recentTarget && !recentCategory &&
    !eventConflicts(candidate, direction, severity, activeEvents, stocks);
}

export function createEarningsMarketEvent({ report, stock, activeEvents = [], recentEvents = [], stocks = [], tickKey, now, intervalMs }) {
  const severity = report?.surprise?.severity;
  const direction = report?.surprise?.direction;
  const impact = Number(report?.surprise?.impact);
  if (!severity || !['positive', 'negative'].includes(direction) || !Number.isFinite(impact) || impact === 0) return null;
  const definition = EVENT_CATALOG.find((entry) => entry.category === 'quarterly_earnings');
  if (!definition || !stock) return null;
  const candidate = { targetType: 'company', target: stock.ticker, name: stock.name, sector: stock.sector };
  if (!isEventCandidateAllowed({ candidate, definition, direction, severity, activeEvents, recentEvents, stocks, now })) return null;

  const targetName = stock.name;
  const selectedHeadline = direction === 'positive' ? definition.positiveHeadline : definition.negativeHeadline;
  const selectedArticle = direction === 'positive' ? definition.positiveArticle : definition.negativeArticle;
  const formatNumber = (value) => `AX$${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  const surpriseLabel = `${report.surprise.compositePct > 0 ? '+' : ''}${Number(report.surprise.compositePct || 0).toFixed(1)}%`;
  const headline = selectedHeadline.replaceAll('{name}', targetName);
  const article = [
    selectedArticle.replaceAll('{name}', targetName),
    `Simulated ${report.periodId} results: revenue ${formatNumber(report.actual.revenue)} versus ${formatNumber(report.expected.revenue)} expected; EPS ${formatNumber(report.actual.eps)} versus ${formatNumber(report.expected.eps)} expected. Composite surprise: ${surpriseLabel}.`,
  ].join(' ');
  const durationTicks = 6;
  const reportId = report.reportId || report._id;
  const eventId = `earnings-${reportId}`;
  return {
    _id: eventId,
    eventSchemaVersion: 1,
    generationType: 'earnings-report',
    source: { type: 'earnings', reportId, periodId: report.periodId },
    targetType: 'company',
    target: stock.ticker,
    targetName,
    affectedTickers: [stock.ticker],
    category: 'quarterly_earnings',
    categoryLabel: definition.label,
    severity,
    direction,
    headline,
    article,
    format: 'ANALYST NOTE',
    impact,
    createdAt: new Date(now),
    startsAt: new Date(now),
    expiresAt: new Date(now + durationTicks * intervalMs),
    durationTicks,
    status: 'active',
    initialImpactAppliedTickKey: tickKey,
    lastPressureTickKey: tickKey,
    announcement: {
      status: 'delegated',
      reportId,
      attempts: 0,
      batchId: null,
      messageId: null,
      claimedUntil: null,
    },
  };
}

function resolveCopy(definition, targetName, direction, severity) {
  const directionLabel = direction === 'positive' ? 'positive' : 'negative';
  const selectedHeadline = direction === 'positive' ? definition.positiveHeadline : definition.negativeHeadline;
  const selectedArticle = direction === 'positive' ? definition.positiveArticle : definition.negativeArticle;
  const template = (selectedHeadline || definition.headline).replaceAll('{name}', targetName).replaceAll('{directionLabel}', directionLabel);
  const article = (selectedArticle || definition.article).replaceAll('{name}', targetName).replaceAll('{directionLabel}', directionLabel);
  const format = definition.format || (severity === 'critical' || severity === 'major'
    ? 'BREAKING NEWS'
    : definition.scopes.includes('market')
      ? 'MARKET BRIEFING'
      : 'COMPANY REPORT');
  return { headline: template, article, format };
}

export function generateMarketEvent({ stocks, activeEvents = [], recentEvents = [], tickKey, now, intervalMs, rng = Math.random }) {
  const severity = selectEventSeverity(rng);
  if (!severity || activeEvents.length >= MAX_ACTIVE_EVENTS || !stocks.length) return null;

  const candidates = candidatesFor(stocks);
  const eligible = [];
  for (const target of candidates) {
    for (const definition of EVENT_CATALOG) {
      // Earnings events must be backed by a persisted report, not an unrelated random headline.
      if (definition.category === 'quarterly_earnings') continue;
      if (!definition.scopes.includes(target.targetType)) continue;
      if (definition.sectors && target.sector && !definition.sectors.includes(target.sector)) continue;
      if (definition.sectors && target.targetType === 'market') continue;
      const directions = definition.direction === 'either' ? ['positive', 'negative'] : [definition.direction];
      for (const direction of directions) {
        if (!isEventCandidateAllowed({ candidate: target, definition, direction, severity, activeEvents, recentEvents, stocks, now })) continue;
        eligible.push({ target, definition, direction });
      }
    }
  }
  if (!eligible.length) return null;

  const { target, definition, direction } = choose(eligible, rng);
  const [minImpact, maxImpact] = EVENT_SEVERITY_RANGES[severity];
  const magnitude = minImpact + rng() * (maxImpact - minImpact);
  const impact = direction === 'positive' ? magnitude : -magnitude;
  const durationTicks = Math.floor(4 + rng() * 9);
  const eventId = `evt-${tickKey}-${target.targetType}-${slug(target.target)}-${definition.category}`;
  const copy = resolveCopy(definition, target.name, direction, severity);
  const affectedTickers = target.targetType === 'company'
    ? [target.target]
    : target.targetType === 'sector'
      ? stocks.filter((stock) => stock.sector === target.target).map((stock) => stock.ticker)
      : stocks.map((stock) => stock.ticker);

  return {
    _id: eventId,
    eventSchemaVersion: 1,
    generationType: 'local-template',
    targetType: target.targetType,
    target: target.target,
    targetName: target.name,
    affectedTickers,
    category: definition.category,
    categoryLabel: definition.label,
    severity,
    direction,
    headline: copy.headline,
    article: copy.article,
    format: target.targetType === 'sector' ? 'SECTOR WATCH'
      : target.targetType === 'market' ? 'MARKET BRIEFING'
        : copy.format,
    impact,
    createdAt: new Date(now),
    startsAt: new Date(now),
    expiresAt: new Date(now + durationTicks * intervalMs),
    durationTicks,
    status: 'active',
    initialImpactAppliedTickKey: tickKey,
    lastPressureTickKey: tickKey,
    announcement: {
      status: 'pending',
      attempts: 0,
      batchId: null,
      messageId: null,
      claimedUntil: null,
      lastError: null,
    },
  };
}
