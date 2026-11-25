import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';

export const createOrderEmbed = (customer, items = [], tip = 0) => {
  const embed = new EmbedBuilder()
  .setTitle("AXO's Star-View Order Terminal")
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
        return `• ${item.name} — \`$${item.price.toFixed(2)}\``;
      })
      .join('\n');

    if (tip > 0) {
      orderList += `\n• **Tip** — \`$${tip.toFixed(2)}\``;
      total += tip;
    }

    embed.addFields(
      { name: 'Selected Items', value: orderList, inline: false },
      { name: '━━━━━━━━━━━━━━', value: `**Total: $${total.toFixed(2)}**`, inline: false }
    );
  }
  return embed;
};

export const getOrderButtons = () => {
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('cafe:menu:sig').setLabel('Signatures').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('cafe:menu:fancy').setLabel('Fancy').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('cafe:menu:coolers').setLabel('Coolers').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('cafe:menu:shakes').setLabel('Shakes').setStyle(ButtonStyle.Primary)
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('cafe:menu:snacks').setLabel('Snacks').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('cafe:menu:desserts').setLabel('Desserts').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('cafe:menu:combos').setLabel('✨ Exclusives').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('cafe:myod:open').setLabel('✨ Make Your Own Drink!!!').setStyle(ButtonStyle.Secondary)
  );
  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('cafe:order:cancel').setLabel('Cancel Order').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('cafe:order:reset').setLabel('Reset Order').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('cafe:order:checkout').setLabel('Confirm Order').setStyle(ButtonStyle.Success)
  );
  return [row1, row2, row3];
};

export const getYesNoButtons = (actionType) => [
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cafe:confirm:${actionType}:yes`).setLabel('Yes').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`cafe:confirm:${actionType}:no`).setLabel('No').setStyle(ButtonStyle.Danger)
  ),
];

export const getDeliveryButtons = () => [
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('cafe:delivery:dinein').setLabel('🍽️ Dine-In').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('cafe:delivery:takeaway').setLabel('🥡 Takeaway').setStyle(ButtonStyle.Primary)
  ),
];

export const getTipButtons = () => [
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('cafe:tip:0').setLabel('No Tip').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('cafe:tip:1').setLabel('$1').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('cafe:tip:2').setLabel('$2').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('cafe:tip:5').setLabel('$5').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('cafe:tip:10').setLabel('$10').setStyle(ButtonStyle.Success)
  ),
];

export const getMYODButtons = (isLastStep) => {
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('cafe:myod:prev').setLabel('Previous').setStyle(ButtonStyle.Secondary)
  );

  if (!isLastStep) {
    row1.addComponents(new ButtonBuilder().setCustomId('cafe:myod:choose').setLabel('Choose').setStyle(ButtonStyle.Success));
  } else {
    row1.addComponents(
      new ButtonBuilder().setCustomId('cafe:myod:reset').setLabel('Reset Drink').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('cafe:myod:confirm').setLabel('Add to Tray').setStyle(ButtonStyle.Success)
    );
  }

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('cafe:nav:back').setLabel('🔙 Back to Terminal').setStyle(ButtonStyle.Danger)
  );

  return [row1, row2];
};

export const getCookingEmbed = (minTime, maxTime) =>
  new EmbedBuilder()
    .setTitle('🍳 Kitchen is Busy!')
    .setColor('#e67e22')
    .setImage('attachment://cafe-counter.png')
    .setDescription(`Your order is being prepared!!\n\n**Estimated Time:** ${minTime}s - ${maxTime}s`)
    .setFooter({ text: 'Quality takes time in the Star-View Lounge...' });