export const calculatePrepTime = (orderItems) => {
  let baseTime = 0;
  for (const item of orderItems) {
    const cat = item.category || '';
    if (cat.includes('signature')) baseTime += 10;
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

export const finalizeDelivery = async (client, customer, orderEmbed, type, guildId = null) => {
  const logId = process.env.CAFE_LOG_CHANNEL_ID;
  const logChannel = logId ? await client.channels.fetch(logId).catch(() => null) : null;

  const targetGuildId = guildId || process.env.GUILD_ID;
  if (targetGuildId && client.profileService) {
    await client.profileService
      .modifyVitals(targetGuildId, customer.id, {
        healthDelta: 5,
        staminaDelta: 5,
        reason: 'Cafe Refreshment',
      })
      .catch(() => {});
  }

  if (type === 'Takeaway') {
    await customer
      .send({ content: `📦 **Your takeaway from AXO's Lounge has arrived!** (+5% HP & Stamina)`, embeds: [orderEmbed] })
      .catch(() => {});
  }

  if (logChannel) {
    await logChannel
      .send({ content: `✅ Order completed for **${customer.tag}** (${type})`, embeds: [orderEmbed] })
      .catch(() => {});
  }
};