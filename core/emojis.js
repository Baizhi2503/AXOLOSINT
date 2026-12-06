export const EMOJIS = {
  currency: '<:axocoin:1579033912271700079>',
  netWorth: '💎',
  health: '❤️',
  stamina: '⚡',
  level: '🎖️',
  xp: '✨',
  stockUp: '📈',
  stockDown: '📉',
  stockFlat: '➖',
  potion: '🧪',
  weapon: '🔫',
  hammer: '🔨',
  neutralizer: '🧬',
  blind: '🔦',
  box: '📦',
  revive: '🕊️',
  ghost: '👻',
  shield: '🛡️',
};

export function formatAX(amount) {
  const num = Number(amount || 0);
  const formatted = Number.isInteger(num)
    ? num.toLocaleString('en-US')
    : num.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return `${EMOJIS.currency} **AX$${formatted}**`;
}

export function formatAXPlain(amount) {
  const num = Number(amount || 0);
  const formatted = Number.isInteger(num)
    ? num.toLocaleString('en-US')
    : num.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return `AX$${formatted}`;
}