export const STOCK_COMPANIES = [
  { ticker: 'NBYT', name: 'NullByte Corp', basePrice: 120.0, volatility: 0.14, sector: 'Cybersecurity', description: 'Develops tools to secure enterprise networks and data.' },
  { ticker: 'KSEC', name: 'KuroSec Systems', basePrice: 185.0, volatility: 0.12, sector: 'Cybersecurity', description: 'Builds security platforms for critical digital systems.' },
  { ticker: 'VSHL', name: 'VoidShell Labs', basePrice: 95.0, volatility: 0.18, sector: 'Security Research', description: 'Researches vulnerabilities and advanced defensive software.' },
  { ticker: 'ZDAY', name: 'ZeroDay Dynamics', basePrice: 310.0, volatility: 0.16, sector: 'Threat Intelligence', description: 'Tracks emerging threats and develops rapid response tools.' },
  { ticker: 'AEGS', name: 'AegisNet Defense', basePrice: 150.0, volatility: 0.09, sector: 'Defence', description: 'Provides network defense systems for public institutions.' },
  { ticker: 'CRPT', name: 'CryptVault Global', basePrice: 210.0, volatility: 0.11, sector: 'Cryptography', description: 'Creates encryption and secure key management products.' },
  { ticker: 'PHNT', name: 'PhantomPacket Inc', basePrice: 75.0, volatility: 0.22, sector: 'Network Security', description: 'Analyzes network traffic to detect hidden intrusions.' },
  { ticker: 'HXWR', name: 'HexWire Telemetry', basePrice: 110.0, volatility: 0.13, sector: 'Security Analytics', description: 'Turns security telemetry into actionable threat insights.' },
  { ticker: 'SHDW', name: 'ShadowRoot Ops', basePrice: 260.0, volatility: 0.15, sector: 'Cybersecurity', description: 'Secures cloud infrastructure and administrative access.' },
  { ticker: 'BFRX', name: 'BufferX Security', basePrice: 64.0, volatility: 0.20, sector: 'Application Security', description: 'Finds and prevents software memory safety weaknesses.' },
  { ticker: 'OBSD', name: 'Obsidian Firewall', basePrice: 175.0, volatility: 0.10, sector: 'Network Security', description: 'Builds firewall and perimeter monitoring technology.' },
  { ticker: 'SYNQ', name: 'SynAck Networks', basePrice: 88.0, volatility: 0.17, sector: 'Networking', description: 'Connects distributed systems with secure network services.' },
  { ticker: 'MWRX', name: 'MalWarex Forensics', basePrice: 142.0, volatility: 0.14, sector: 'Digital Forensics', description: 'Investigates malware incidents and recovers digital evidence.' },
  { ticker: 'QBIT', name: 'QubitCipher Tech', basePrice: 290.0, volatility: 0.15, sector: 'Cryptography', description: 'Develops cryptographic tools for next-generation computing.' },
  { ticker: 'DARK', name: 'DarkTrace Syndicate', basePrice: 198.0, volatility: 0.13, sector: 'Threat Intelligence', description: 'Provides threat monitoring and cyber risk analysis.' },
  { ticker: 'NFRG', name: 'NeuralForge Systems', basePrice: 245, volatility: 0.17, sector: 'AI', description: 'Builds AI systems for security analysis and automation.' },
  { ticker: 'DCAI', name: 'DeepCore Intelligence', basePrice: 320, volatility: 0.19, sector: 'AI', description: 'Develops machine learning tools for complex intelligence tasks.' },
  { ticker: 'SYDX', name: 'Synapse Dynamics', basePrice: 175, volatility: 0.16, sector: 'AI', description: 'Creates adaptive AI platforms for enterprise operations.' },
  { ticker: 'CGLX', name: 'Cognitivex Labs', basePrice: 195, volatility: 0.21, sector: 'AI', description: 'Researches cognitive computing and applied neural models.' },
  { ticker: 'TSTC', name: 'Titan Strategic Technologies', basePrice: 285, volatility: 0.13, sector: 'Defence', description: 'Supplies integrated technology for defense operations.' },
  { ticker: 'VKDY', name: 'Valkyrie Dynamics', basePrice: 210, volatility: 0.20, sector: 'Defence', description: 'Develops autonomous systems for defense and security.' },
  { ticker: 'IRCL', name: 'Ironclad Defence Systems', basePrice: 340, volatility: 0.12, sector: 'Defence', description: 'Builds resilient systems for defense infrastructure.' },
  { ticker: 'ORNX', name: 'Orbital Nexus', basePrice: 265, volatility: 0.18, sector: 'Aerospace', description: 'Provides satellite communications and orbital services.' },
  { ticker: 'NVLI', name: 'NovaLaunch Industries', basePrice: 390, volatility: 0.22, sector: 'Aerospace', description: 'Designs launch systems for commercial space missions.' },
  { ticker: 'MNVR', name: 'MechNova Robotics', basePrice: 225, volatility: 0.18, sector: 'Robotics', description: 'Builds industrial robots for high-precision work.' },
  { ticker: 'QTSL', name: 'QuantumSilica', basePrice: 420, volatility: 0.17, sector: 'Semiconductors', description: 'Designs advanced silicon for quantum computing systems.' },
  { ticker: 'VCTR', name: 'VectorChip Technologies', basePrice: 365, volatility: 0.15, sector: 'Semiconductors', description: 'Develops efficient processors for connected devices.' },
  { ticker: 'ENRG', name: 'Helios Energy Corporation', basePrice: 185, volatility: 0.11, sector: 'Energy', description: 'Produces renewable energy and grid management technology.' },
  { ticker: 'MFIN', name: 'Meridian Financial Technologies', basePrice: 205, volatility: 0.14, sector: 'Fintech', description: 'Builds digital payment and financial data platforms.' },
  { ticker: 'AETH', name: 'AetherLink Networks', basePrice: 165, volatility: 0.14, sector: 'Networking', description: 'Provides resilient connectivity for distributed networks.' },
];

// Fictional, deterministic annualized fundamentals used to initialize each company once.
// Revenue is in AX$ billions; shares are in millions. These seeds never overwrite market prices.
export const COMPANY_FINANCIAL_SEEDS = Object.freeze({
  NBYT: { annualRevenueB: 4.2, operatingMarginPct: 18, annualGrowthPct: 9, cashRunwayMonths: 10, debtToRevenue: 0.22, sharesM: 120 },
  KSEC: { annualRevenueB: 3.1, operatingMarginPct: 22, annualGrowthPct: 7, cashRunwayMonths: 14, debtToRevenue: 0.12, sharesM: 95 },
  VSHL: { annualRevenueB: 0.72, operatingMarginPct: 10, annualGrowthPct: 18, cashRunwayMonths: 12, debtToRevenue: 0.04, sharesM: 58 },
  ZDAY: { annualRevenueB: 2.4, operatingMarginPct: 24, annualGrowthPct: 12, cashRunwayMonths: 15, debtToRevenue: 0.08, sharesM: 80 },
  AEGS: { annualRevenueB: 6.8, operatingMarginPct: 13, annualGrowthPct: 4, cashRunwayMonths: 8, debtToRevenue: 0.45, sharesM: 140 },
  CRPT: { annualRevenueB: 2.9, operatingMarginPct: 27, annualGrowthPct: 10, cashRunwayMonths: 20, debtToRevenue: 0.05, sharesM: 90 },
  PHNT: { annualRevenueB: 0.86, operatingMarginPct: 8, annualGrowthPct: 15, cashRunwayMonths: 9, debtToRevenue: 0.18, sharesM: 70 },
  HXWR: { annualRevenueB: 1.35, operatingMarginPct: 17, annualGrowthPct: 12, cashRunwayMonths: 11, debtToRevenue: 0.1, sharesM: 75 },
  SHDW: { annualRevenueB: 4.6, operatingMarginPct: 25, annualGrowthPct: 16, cashRunwayMonths: 16, debtToRevenue: 0.07, sharesM: 100 },
  BFRX: { annualRevenueB: 0.62, operatingMarginPct: -3, annualGrowthPct: 20, cashRunwayMonths: 13, debtToRevenue: 0.15, sharesM: 65 },
  OBSD: { annualRevenueB: 3.4, operatingMarginPct: 19, annualGrowthPct: 6, cashRunwayMonths: 12, debtToRevenue: 0.28, sharesM: 110 },
  SYNQ: { annualRevenueB: 2.6, operatingMarginPct: 11, annualGrowthPct: 8, cashRunwayMonths: 7, debtToRevenue: 0.34, sharesM: 125 },
  MWRX: { annualRevenueB: 1.1, operatingMarginPct: 14, annualGrowthPct: 11, cashRunwayMonths: 10, debtToRevenue: 0.1, sharesM: 62 },
  QBIT: { annualRevenueB: 3.8, operatingMarginPct: 29, annualGrowthPct: 13, cashRunwayMonths: 22, debtToRevenue: 0.04, sharesM: 105 },
  DARK: { annualRevenueB: 2.1, operatingMarginPct: 20, annualGrowthPct: 9, cashRunwayMonths: 11, debtToRevenue: 0.12, sharesM: 84 },
  NFRG: { annualRevenueB: 2.7, operatingMarginPct: 8, annualGrowthPct: 25, cashRunwayMonths: 16, debtToRevenue: 0.08, sharesM: 145 },
  DCAI: { annualRevenueB: 4.9, operatingMarginPct: 14, annualGrowthPct: 31, cashRunwayMonths: 18, debtToRevenue: 0.1, sharesM: 160 },
  SYDX: { annualRevenueB: 1.8, operatingMarginPct: 5, annualGrowthPct: 20, cashRunwayMonths: 13, debtToRevenue: 0.05, sharesM: 130 },
  CGLX: { annualRevenueB: 1.25, operatingMarginPct: -8, annualGrowthPct: 34, cashRunwayMonths: 16, debtToRevenue: 0.02, sharesM: 95 },
  TSTC: { annualRevenueB: 9.2, operatingMarginPct: 12, annualGrowthPct: 5, cashRunwayMonths: 7, debtToRevenue: 0.52, sharesM: 250 },
  VKDY: { annualRevenueB: 5.3, operatingMarginPct: 9, annualGrowthPct: 17, cashRunwayMonths: 9, debtToRevenue: 0.35, sharesM: 210 },
  IRCL: { annualRevenueB: 7.4, operatingMarginPct: 16, annualGrowthPct: 6, cashRunwayMonths: 15, debtToRevenue: 0.2, sharesM: 185 },
  ORNX: { annualRevenueB: 6.5, operatingMarginPct: 18, annualGrowthPct: 12, cashRunwayMonths: 10, debtToRevenue: 0.55, sharesM: 200 },
  NVLI: { annualRevenueB: 11.8, operatingMarginPct: 7, annualGrowthPct: 22, cashRunwayMonths: 8, debtToRevenue: 0.72, sharesM: 240 },
  MNVR: { annualRevenueB: 3.3, operatingMarginPct: 15, annualGrowthPct: 19, cashRunwayMonths: 14, debtToRevenue: 0.16, sharesM: 150 },
  QTSL: { annualRevenueB: 12.5, operatingMarginPct: 27, annualGrowthPct: 21, cashRunwayMonths: 18, debtToRevenue: 0.32, sharesM: 220 },
  VCTR: { annualRevenueB: 10.1, operatingMarginPct: 31, annualGrowthPct: 9, cashRunwayMonths: 24, debtToRevenue: 0.08, sharesM: 240 },
  ENRG: { annualRevenueB: 18.2, operatingMarginPct: 14, annualGrowthPct: 7, cashRunwayMonths: 9, debtToRevenue: 0.68, sharesM: 300 },
  MFIN: { annualRevenueB: 4.1, operatingMarginPct: 21, annualGrowthPct: 18, cashRunwayMonths: 12, debtToRevenue: 0.4, sharesM: 180 },
  AETH: { annualRevenueB: 2.5, operatingMarginPct: 16, annualGrowthPct: 13, cashRunwayMonths: 10, debtToRevenue: 0.22, sharesM: 125 },
});

const POTION_TYPES = [
  { id: 'chat_xp', label: 'Chat XP Potion', durationMin: 45 },
  { id: 'stats_xp', label: 'Stats Multiplier Potion', durationMin: 45 },
  { id: 'health', label: 'Bio-Nano Health Elixir', durationMin: 0 },
  { id: 'defense', label: 'Aegis Defense Tonic', durationMin: 60 },
];

const POTION_TIERS = [
  { mult: 0.2, tag: '0.2x (Cursed)', price: 65 },
  { mult: 0.5, tag: '0.5x (Diluted)', price: 90 },
  { mult: 1.2, tag: '1.2x (Mild)', price: 140 },
  { mult: 1.5, tag: '1.5x (Potent)', price: 220 },
  { mult: 2.0, tag: '2.0x (Overdrive)', price: 360 },
  { mult: 3.0, tag: '3.0x (Apex)', price: 600 },
];

export const POTION_CATALOG = POTION_TYPES.flatMap((p) =>
  POTION_TIERS.map((t) => ({
    id: `potion_${p.id}_${String(t.mult).replace('.', '_')}`,
    category: 'potions',
    name: `${p.label} [${t.tag}]`,
    effectType: p.id,
    multiplier: t.mult,
    durationMs: p.durationMin * 60 * 1000,
    price: t.price,
    maxStock: t.mult >= 2.0 ? 3 : 6,
    description:
      p.id === 'health'
        ? t.mult < 1.0
          ? `Cursed elixir: drains ${Math.round(20 / t.mult)} HP on use.`
          : `Instantly restores ${Math.round(25 * t.mult)} HP.`
        : `Applies a ${t.mult}x ${p.label.replace(' Potion', '').replace(' Tonic', '')} modifier for ${p.durationMin}m.`,
  }))
);

export const WEAPON_CATALOG = [
  {
    id: 'weapon_mute_hammer',
    category: 'weapons',
    name: '🔨 Mute Hammer',
    price: 320,
    maxStock: 4,
    description: 'Slams a target with a 1-minute server mute.',
  },
  {
    id: 'weapon_flashbang',
    category: 'weapons',
    name: '🔦 Neural Flashbang',
    price: 290,
    maxStock: 4,
    description: 'Blinds a target for 3 minutes — wipes their Read Message History temporarily.',
  },
  {
    id: 'weapon_revolver',
    category: 'weapons',
    name: '🔫 Russian Roulette Revolver',
    price: 450,
    maxStock: 3,
    description: '50% chance to instantly eliminate your target; 50% chance it backfires and kills you.',
  },
  {
    id: 'weapon_stat_neutralizer',
    category: 'weapons',
    name: '🧬 Stat Neutralizer',
    price: 280,
    maxStock: 5,
    description: 'Injects a target to reduce one chosen stat by 5.0 points (scaled by Anger).',
  },
  {
    id: 'weapon_emp_jammer',
    category: 'weapons',
    name: '📡 EMP XP Jammer',
    price: 240,
    maxStock: 5,
    description: 'Scrambles a target’s neural link, blocking their Chat XP gain for 30 minutes.',
  },
  {
    id: 'weapon_packet_sniffer',
    category: 'weapons',
    name: '🕵️ Wallet Packet Sniffer',
    price: 350,
    maxStock: 4,
    description: 'Siphons 8%–15% of an unshielded target’s AX$ wallet.',
  },
  {
    id: 'weapon_revive_token',
    category: 'weapons',
    name: '🕊️ Revive Token',
    price: 500,
    maxStock: 3,
    description: 'Instantly resurrects you from Ghost status and restores all stripped roles.',
  },
];

export const MYSTERY_BOX_CATALOG = [
  {
    id: 'box_tier_1',
    category: 'boxes',
    tier: 1,
    name: '📦 Tier I • Scrapper Crate',
    price: 450,
    maxStock: 4,
    description: 'Drops AX$60–AX$200.',
  },
  {
    id: 'box_tier_2',
    category: 'boxes',
    tier: 2,
    name: '📦 Tier II • Cipher Cache',
    price: 1100,
    maxStock: 3,
    description: 'Drops AX$180–AX$480 + 65% chance for a mild potion.',
  },
  {
    id: 'box_tier_3',
    category: 'boxes',
    tier: 3,
    name: '📦 Tier III • Zero-Day Vault',
    price: 2500,
    maxStock: 2,
    description: 'Drops AX$400–AX$950 + 65% potion & 50% weapon chance.',
  },
  {
    id: 'box_tier_4',
    category: 'boxes',
    tier: 4,
    name: '📦 Tier IV • Sovereign Blackbox',
    price: 5500,
    maxStock: 1,
    description: 'Drops AX$900–AX$1,900 + 65% Apex potion & 50% weapon chance.',
  },
];

export const ALL_MARKET_ITEMS = [
  ...POTION_CATALOG,
  ...WEAPON_CATALOG,
  ...MYSTERY_BOX_CATALOG,
];
