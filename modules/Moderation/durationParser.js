const UNIT_MS = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
};

export function parseDuration(input) {
  if (!input || !input.trim()) {
    return { valid: true, permanent: true, ms: null, label: 'Permanent' };
  }

  const normalized = input.trim().toLowerCase();
  if (normalized === 'perm' || normalized === 'permanent') {
    return { valid: true, permanent: true, ms: null, label: 'Permanent' };
  }

  const match = normalized.match(/^(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks)$/);
  if (!match) {
    return { valid: false, permanent: false, ms: null, label: null };
  }

  const amount = Number(match[1]);
  const unitKey = match[2][0];
  if (amount <= 0 || !UNIT_MS[unitKey]) {
    return { valid: false, permanent: false, ms: null, label: null };
  }

  const ms = amount * UNIT_MS[unitKey];
  const fullNames = { s: 'second', m: 'minute', h: 'hour', d: 'day', w: 'week' };
  const label = `${amount} ${fullNames[unitKey]}${amount === 1 ? '' : 's'}`;

  return { valid: true, permanent: false, ms, label };
}