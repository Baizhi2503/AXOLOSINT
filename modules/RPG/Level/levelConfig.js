export const MAX_LEVEL = 100;

export const LEVEL_MILESTONES = [
  { level: 1, title: 'Baby Axol', envKey: 'LEVEL_1_ROLE_ID' },
  { level: 10, title: 'Newbie Axol', envKey: 'LEVEL_10_ROLE_ID' },
  { level: 20, title: 'Packet Sniffer', envKey: 'LEVEL_20_ROLE_ID' },
  { level: 30, title: 'Script Kiddie', envKey: 'LEVEL_30_ROLE_ID' },
  { level: 40, title: 'Recon Scout', envKey: 'LEVEL_40_ROLE_ID' },
  { level: 50, title: 'Exploit Crafter', envKey: 'LEVEL_50_ROLE_ID' },
  { level: 60, title: 'Root Hunter', envKey: 'LEVEL_60_ROLE_ID' },
  { level: 70, title: 'Zero-Day Architect', envKey: 'LEVEL_70_ROLE_ID' },
  { level: 80, title: 'Shadow Operator', envKey: 'LEVEL_80_ROLE_ID' },
  { level: 90, title: 'Void Cryptographer', envKey: 'LEVEL_90_ROLE_ID' },
  { level: 100, title: 'Apex Cyber Sovereign', envKey: 'LEVEL_100_ROLE_ID' },
];

export function xpRequiredForLevel(level) {
  if (level >= MAX_LEVEL) return Infinity;
  return Math.floor(100 * Math.pow(level, 1.65));
}

export function getMilestoneForLevel(level) {
  let matched = LEVEL_MILESTONES[0];
  for (const m of LEVEL_MILESTONES) {
    if (level >= m.level) matched = m;
  }
  return matched;
}