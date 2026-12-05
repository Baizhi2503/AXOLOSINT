export const calculatePrepTime = (orderItems) => {
  let baseTime = 0;
  for (const item of orderItems) {
    const cat = item.category || '';
    if (cat === 'sig' || cat.includes('signature')) baseTime += 10;
    else if (cat.includes('fancy')) baseTime += 15;
    else if (cat.includes('coolers') || cat.includes('shakes')) baseTime += 10;
    else if (cat.includes('snacks')) baseTime += 30;
    else if (cat.includes('desserts')) baseTime += 10;
    else if (cat.includes('combos')) baseTime += 45;
    else baseTime += 15;
  }
  const minTime = Math.floor(baseTime * 0.75);
  const maxTime = Math.floor(baseTime * 1.25);
  return { minTime, maxTime };
};

export const constructMYODName = (s) => {
  const parts = [];
  if (s.temp?.label === 'Cold' && s.ice?.label && s.ice.label !== 'No Ice') parts.push('Iced');
  if (s.size?.label) parts.push(s.size.label);

  if (s.flavor?.label && s.flavor.label !== 'None') {
    let flavorStr = s.flavor.label;
    if (s.flavor_shots?.label) {
      const pumps = s.flavor_shots.label.split(' ')[0];
      flavorStr = `${pumps} ${flavorStr}`;
    }
    parts.push(flavorStr);
  }

  if (s.isCoffee?.label === 'Yes') {
    if (s.shots?.label && s.shots.label !== 'None') {
      const shotStr = s.shots.label.split(' ')[0];
      parts.push(shotStr);
    }
    parts.push(s.type?.label ? s.type.label : 'Coffee');
  } else {
    parts.push('Shake');
  }

  return parts.join(' ') || 'Custom Star-Drink';
};

function computeTasteProfileStats(items = []) {
  if (!items.length) return {};

  const rollInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  const sample = items[Math.floor(Math.random() * items.length)];
  const name = (sample.name || '').toLowerCase();
  const cat = (sample.category || '').toLowerCase();
  const deltas = {};

  if (/spicy|chili|jalape|arrabbiata|kimchi|supernova|blackhole|espresso|americano|nitro/.test(name)) {
    const stat = Math.random() < 0.65 ? 'intellect' : 'anger';
    deltas[stat] = rollInt(1, 2);
  } else if (/rose|gold|saffron|galaxy|holographic|orchid|velvet|fancy/.test(name) || cat === 'fancy') {
    const stat = Math.random() < 0.7 ? 'charm' : 'joy';
    deltas[stat] = rollInt(1, 3);
  } else if (cat === 'desserts' || /cake|cookie|waffle|pancake|shake|frappe|oreo|caramel|vanilla|honey|berry/.test(name)) {
    const stat = Math.random() < 0.6 ? 'joy' : 'charm';
    deltas[stat] = rollInt(1, 2);
  } else if (/matcha|zen|tea|chamomile|lavender|cucumber|mint|lemonade|cooler/.test(name) || cat === 'coolers') {
    deltas.kindness = rollInt(1, 2);
    deltas.anger = -1;
  } else {
    const pool = ['joy', 'kindness', 'intellect', 'charm'];
    const pick = pool[Math.floor(Math.random() * pool.length)];
    deltas[pick] = 1;
  }

  return deltas;
}

export const finalizeDelivery = async (client, customer, orderEmbed, type, guildId = null, orderItems = []) => {
  const logId = process.env.CAFE_LOG_CHANNEL_ID;
  const logChannel = logId ? await client.channels.fetch(logId).catch(() => null) : null;

  const targetGuildId = guildId || process.env.GUILD_ID;
  const buffProcced = Math.random() < 0.20; // 20% chance per order to trigger vitals & taste buff
  let statSummary = '';

  if (buffProcced && targetGuildId && client.profileService) {
    await client.profileService
      .modifyVitals(targetGuildId, customer.id, {
        healthDelta: 5,
        staminaDelta: 5,
        reason: 'Cafe Refreshment',
      })
      .catch(() => {});

    const tasteStats = computeTasteProfileStats(orderItems);
    if (Object.keys(tasteStats).length > 0) {
      await client.profileService
        .adjustStats(targetGuildId, customer.id, tasteStats, 'Cafe Taste Profile')
        .catch(() => {});

      statSummary = Object.entries(tasteStats)
        .filter(([, v]) => v !== 0)
        .map(([k, v]) => `${k.toUpperCase()} ${v > 0 ? `+${v}` : v}`)
        .join(', ');
    }
  }

  if (buffProcced) {
    orderEmbed.addFields({
      name: '✨ Taste Profile Boost (20% Proc!)',
      value: statSummary ? `+5% HP & Stamina • **${statSummary}**` : '+5% HP & Stamina',
      inline: false,
    });
  }

  if (type === 'Takeaway') {
    await customer
      .send({ content: `📦 **Your takeaway from AXO's Lounge has arrived!**`, embeds: [orderEmbed] })
      .catch(() => {});
  }

  if (logChannel) {
    await logChannel
      .send({ content: `✅ Order completed for **${customer.tag}** (${type})`, embeds: [orderEmbed] })
      .catch(() => {});
  }
};