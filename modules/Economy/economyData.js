export const STOCK_COMPANIES = [
  { ticker: 'NBYT', name: 'NullByte Corp', basePrice: 120.0, volatility: 0.14 },
  { ticker: 'KSEC', name: 'KuroSec Systems', basePrice: 185.0, volatility: 0.12 },
  { ticker: 'VSHL', name: 'VoidShell Labs', basePrice: 95.0, volatility: 0.18 },
  { ticker: 'ZDAY', name: 'ZeroDay Dynamics', basePrice: 310.0, volatility: 0.16 },
  { ticker: 'AEGS', name: 'AegisNet Defense', basePrice: 150.0, volatility: 0.09 },
  { ticker: 'CRPT', name: 'CryptVault Global', basePrice: 210.0, volatility: 0.11 },
  { ticker: 'PHNT', name: 'PhantomPacket Inc', basePrice: 75.0, volatility: 0.22 },
  { ticker: 'HXWR', name: 'HexWire Telemetry', basePrice: 110.0, volatility: 0.13 },
  { ticker: 'SHDW', name: 'ShadowRoot Ops', basePrice: 260.0, volatility: 0.15 },
  { ticker: 'BFRX', name: 'BufferX Security', basePrice: 64.0, volatility: 0.20 },
  { ticker: 'OBSD', name: 'Obsidian Firewall', basePrice: 175.0, volatility: 0.10 },
  { ticker: 'SYNQ', name: 'SynAck Networks', basePrice: 88.0, volatility: 0.17 },
  { ticker: 'MWRX', name: 'MalWarex Forensics', basePrice: 142.0, volatility: 0.14 },
  { ticker: 'QBIT', name: 'QubitCipher Tech', basePrice: 290.0, volatility: 0.15 },
  { ticker: 'DARK', name: 'DarkTrace Syndicate', basePrice: 198.0, volatility: 0.13 },
];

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
        ? `Instantly restores ${Math.round(25 * t.mult)} HP (or drains HP if cursed).`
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
    description: 'Drops AX$45–AX$155 (1% chance for AX$1,125–AX$1,575 jackpot) + rare potion.',
  },
  {
    id: 'box_tier_2',
    category: 'boxes',
    tier: 2,
    name: '📦 Tier II • Cipher Cache',
    price: 1100,
    maxStock: 3,
    description: 'Drops AX$110–AX$385 (1% chance for AX$2,750–AX$3,850 jackpot) + potion chance.',
  },
  {
    id: 'box_tier_3',
    category: 'boxes',
    tier: 3,
    name: '📦 Tier III • Zero-Day Vault',
    price: 2500,
    maxStock: 2,
    description: 'Drops AX$250–AX$875 (1% chance for AX$6,250–AX$8,750 jackpot) + gear chance.',
  },
  {
    id: 'box_tier_4',
    category: 'boxes',
    tier: 4,
    name: '📦 Tier IV • Sovereign Blackbox',
    price: 5500,
    maxStock: 1,
    description: 'Drops AX$550–AX$1,925 (1% chance for AX$13,750–AX$19,250 jackpot) + Apex loot.',
  },
];

export const ALL_MARKET_ITEMS = [
  ...POTION_CATALOG,
  ...WEAPON_CATALOG,
  ...MYSTERY_BOX_CATALOG,
];