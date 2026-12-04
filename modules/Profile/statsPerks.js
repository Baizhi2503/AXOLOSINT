export function getStatTier(value) {
  const v = Number(value) || 0;
  if (v >= 100) return 4;
  if (v >= 75) return 3;
  if (v >= 50) return 2;
  if (v >= 25) return 1;
  return 0;
}

export function hasTopStatRole(member, statKey) {
  if (!member?.roles?.cache) return false;

  const envMap = {
    anger: process.env.TOP_ANGER_ROLE_ID,
    kindness: process.env.TOP_KIND_ROLE_ID,
    charm: process.env.TOP_CHARM_ROLE_ID,
    intellect: process.env.TOP_INTELLECT_ROLE_ID,
    joy: process.env.TOP_JOY_ROLE_ID,
  };

  const nameMap = {
    anger: '#1 anger',
    kindness: '#1 kind',
    charm: '#1 charm',
    intellect: '#1 intellect',
    joy: '#1 joy',
  };

  const envRoleId = envMap[statKey]?.trim();
  if (envRoleId && member.roles.cache.has(envRoleId)) return true;

  const targetName = nameMap[statKey];
  return member.roles.cache.some((r) => r.name.toLowerCase().trim() === targetName);
}

export function computeOperatorPerks(profile, member = null) {
  const s = profile?.stats || {};

  const charmTier = getStatTier(s.charm);
  const kindTier = getStatTier(s.kindness);
  const angerTier = getStatTier(s.anger);
  const intellectTier = getStatTier(s.intellect);
  const joyTier = getStatTier(s.joy);

  const isTopCharm = hasTopStatRole(member, 'charm');
  const isTopKind = hasTopStatRole(member, 'kindness');
  const isTopAnger = hasTopStatRole(member, 'anger');
  const isTopIntellect = hasTopStatRole(member, 'intellect');
  const isTopJoy = hasTopStatRole(member, 'joy');

  // 1. Charm -> Cafe Discount (5% / 10% / 15% / 20% + 5% for #1 Charm)
  const cafeDiscountPct = [0, 5, 10, 15, 20][charmTier] + (isTopCharm ? 5 : 0);

  // 2. Charm + Kindness -> Permanent Potion Bonus Multiplier
  const charmPotionBoost = [0, 0.10, 0.20, 0.30, 0.40][charmTier] + (isTopCharm ? 0.15 : 0);
  const kindPotionBoost = [0, 0.10, 0.20, 0.30, 0.40][kindTier] + (isTopKind ? 0.15 : 0);
  const potionBonusMultiplier = Number((1 + charmPotionBoost + kindPotionBoost).toFixed(2));

  // 3. Anger -> Outgoing Weapon Damage Multiplier
  const damageMultiplier = Number(
    ([1.0, 1.15, 1.30, 1.50, 1.75][angerTier] + (isTopAnger ? 0.25 : 0)).toFixed(2)
  );

  // 4. Intellect -> Stock Market Buy Discount & Sell Bonus (3% / 6% / 10% / 15% + 5% for #1 Intellect)
  const stockEdgePct = [0, 3, 6, 10, 15][intellectTier] + (isTopIntellect ? 5 : 0);

  // 5. Joy -> Positive Stat Gain Multiplier (1.0x / 1.1x / 1.2x / 1.35x / 1.5x + 0.2x for #1 Joy)
  const joyStatMultiplier = Number(
    ([1.0, 1.10, 1.20, 1.35, 1.50][joyTier] + (isTopJoy ? 0.20 : 0)).toFixed(2)
  );

  return {
    tiers: {
      charm: charmTier,
      kindness: kindTier,
      anger: angerTier,
      intellect: intellectTier,
      joy: joyTier,
    },
    topRoles: {
      charm: isTopCharm,
      kindness: isTopKind,
      anger: isTopAnger,
      intellect: isTopIntellect,
      joy: isTopJoy,
    },
    cafeDiscountPct,
    potionBonusMultiplier,
    damageMultiplier,
    stockEdgePct,
    joyStatMultiplier,
  };
}