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

const TAG_MIN_HOLD_MS = 24 * 60 * 60 * 1000; // 24 hours

export function computeOperatorPerks(profile, member = null) {
  const s = profile?.stats || {};

  const boosterRoleId = process.env.SERVER_BOOSTER_ROLE_ID?.trim();
  const tagRoleId = process.env.SERVER_TAG_ROLE_ID?.trim();
  const isBooster = Boolean(boosterRoleId && member?.roles?.cache?.has(boosterRoleId));
  const hasTagRole = Boolean(tagRoleId && member?.roles?.cache?.has(tagRoleId));
  const tagAdoptedAt = Number(profile?.tagAdoptedAt || 0);
  const isTagValid = Boolean(
    hasTagRole && tagAdoptedAt > 0 && Date.now() - tagAdoptedAt >= TAG_MIN_HOLD_MS
  );
  const rpgMultiplier = Number((1 + (isBooster ? 0.5 : 0) + (isTagValid ? 0.2 : 0)).toFixed(2));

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

  const cafeDiscountPct = [0, 5, 10, 15, 20][charmTier] + (isTopCharm ? 5 : 0);

  const charmPotionBoost = [0, 0.10, 0.20, 0.30, 0.40][charmTier] + (isTopCharm ? 0.15 : 0);
  const kindPotionBoost = [0, 0.10, 0.20, 0.30, 0.40][kindTier] + (isTopKind ? 0.15 : 0);
  const potionBonusMultiplier = Number(((1 + charmPotionBoost + kindPotionBoost) * rpgMultiplier).toFixed(2));

  const damageMultiplier = Number(
    (([1.0, 1.15, 1.30, 1.50, 1.75][angerTier] + (isTopAnger ? 0.25 : 0)) * rpgMultiplier).toFixed(2)
  );

  const stockEdgePct = [0, 3, 6, 10, 15][intellectTier] + (isTopIntellect ? 5 : 0);

  const joyStatMultiplier = Number(
    (([1.0, 1.10, 1.20, 1.35, 1.50][joyTier] + (isTopJoy ? 0.20 : 0)) * rpgMultiplier).toFixed(2)
  );

  const topRoles = {
    charm: isTopCharm,
    kindness: isTopKind,
    anger: isTopAnger,
    intellect: isTopIntellect,
    joy: isTopJoy,
  };
  const topRoleCount = Object.values(topRoles).filter(Boolean).length;

  return {
    tiers: {
      charm: charmTier,
      kindness: kindTier,
      anger: angerTier,
      intellect: intellectTier,
      joy: joyTier,
    },
    topRoles,
    topRoleCount,
    isBooster,
    isTagValid,
    rpgMultiplier,
    cafeDiscountPct,
    potionBonusMultiplier,
    damageMultiplier,
    stockEdgePct,
    joyStatMultiplier,
  };
}