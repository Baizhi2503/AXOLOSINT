import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';

export const createOrderEmbed = (customer, items = [], tip = 0, orderId = '') => {
  const title = orderId
    ? `AXO's Star-View Order Terminal • Ticket #${orderId}`
    : "AXO's Star-View Order Terminal";

  const embed = new EmbedBuilder()
    .setTitle(title)
    .setColor('#2f3136')
    .setImage('attachment://cafe-counter.png')
    .setDescription(
      `<:StrawberryAxolotl:1565708496584835253> **Welcome to the Lounge!**\n**Customer:** <@${customer.id}>\n\n${items.length === 0 ? '🚀 *Start ordering!!!*' : 'Current selection below:'}`
    );

  if (items.length > 0) {
    let total = 0;
    let orderList = items
      .map((item) => {
        total += item.price;
        return `• ${item.name} — \`AX$${item.price.toFixed(2)}\``;
      })
      .join('\n');

    if (tip > 0) {
      orderList += `\n• **Tip** — \`AX$${tip.toFixed(2)}\``;
      total += tip;
    }

    embed.addFields(
      { name: 'Selected Items', value: orderList, inline: false },
      { name: '━━━━━━━━━━━━━━', value: `**Total: AX$${total.toFixed(2)}**`, inline: false }
    );
  }
  return embed;
};

export const getOrderButtons = (orderId) => {
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cafe:${orderId}:menu:sig`).setLabel('Signatures').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:menu:fancy`).setLabel('Fancy').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:menu:coolers`).setLabel('Coolers').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:menu:shakes`).setLabel('Shakes').setStyle(ButtonStyle.Primary)
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cafe:${orderId}:menu:snacks`).setLabel('Snacks').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:menu:desserts`).setLabel('Desserts').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:menu:combos`).setLabel('✨ Exclusives').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:myod:open`).setLabel('✨ Make Your Own Drink!!!').setStyle(ButtonStyle.Secondary)
  );
  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cafe:${orderId}:order:cancel`).setLabel('Cancel Order').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:order:reset`).setLabel('Reset Order').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:order:checkout`).setLabel('Confirm Order').setStyle(ButtonStyle.Success)
  );
  return [row1, row2, row3];
};

export const getYesNoButtons = (orderId, actionType) => [
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cafe:${orderId}:confirm:${actionType}:yes`).setLabel('Yes').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:confirm:${actionType}:no`).setLabel('No').setStyle(ButtonStyle.Danger)
  ),
];

export const getDeliveryButtons = (orderId) => [
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cafe:${orderId}:delivery:dinein`).setLabel('🍽️ Dine-In').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:delivery:takeaway`).setLabel('🥡 Takeaway').setStyle(ButtonStyle.Primary)
  ),
];

export const getTipButtons = (orderId) => [
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cafe:${orderId}:tip:0`).setLabel('No Tip').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:tip:1`).setLabel('AX$1').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:tip:2`).setLabel('AX$2').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:tip:5`).setLabel('AX$5').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:tip:10`).setLabel('AX$10').setStyle(ButtonStyle.Success)
  ),
];

export const getMYODButtons = (orderId, isLastStep) => {
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cafe:${orderId}:myod:prev`).setLabel('Previous').setStyle(ButtonStyle.Secondary)
  );

  if (!isLastStep) {
    row1.addComponents(new ButtonBuilder().setCustomId(`cafe:${orderId}:myod:choose`).setLabel('Choose').setStyle(ButtonStyle.Success));
  } else {
    row1.addComponents(
      new ButtonBuilder().setCustomId(`cafe:${orderId}:myod:reset`).setLabel('Reset Drink').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`cafe:${orderId}:myod:confirm`).setLabel('Add to Tray').setStyle(ButtonStyle.Success)
    );
  }

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cafe:${orderId}:nav:back`).setLabel('🔙 Back to Terminal').setStyle(ButtonStyle.Danger)
  );

  return [row1, row2];
};

export const getCookingEmbed = (orderId, queuePosition, minTime, maxTime) =>
  new EmbedBuilder()
    .setTitle(`🍳 Kitchen Queue • Ticket #${orderId}`)
    .setColor('#e67e22')
    .setImage('attachment://cafe-counter.png')
    .setDescription(
      `Your order is in the kitchen queue!\n\n` +
      `**Queue Position:** \`#${queuePosition}\`\n` +
      `**Estimated Prep Time:** ${minTime}s - ${maxTime}s`
    )
    .setFooter({ text: 'Quality takes time in the Star-View Lounge...' });