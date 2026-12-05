import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const menuData = JSON.parse(fs.readFileSync(path.join(__dirname, 'menu.json'), 'utf-8'));

export const getItemsForCategory = (category) => {
  let items = [];
  if (category === 'sig') {
    items = [
      ...(menuData.menu.signature_hot_drinks || []).map((i) => ({ ...i, sub: 'Hot' })),
      ...(menuData.menu.signature_cold_drinks || []).map((i) => ({ ...i, sub: 'Cold' })),
    ];
  } else if (category === 'fancy') {
    items = [
      ...(menuData.menu.fancy_hot_drinks || []).map((i) => ({ ...i, sub: 'Hot' })),
      ...(menuData.menu.fancy_cold_drinks || []).map((i) => ({ ...i, sub: 'Cold' })),
    ];
  } else if (category === 'combos') {
    items = menuData.menu.member_exclusive_combos || [];
  } else {
    const data = menuData.menu[category];
    if (Array.isArray(data)) {
      items = data;
    } else if (data && typeof data === 'object') {
      for (const [subName, subItems] of Object.entries(data)) {
        items.push(...subItems.map((item) => ({ ...item, sub: subName.replace(/_/g, ' ') })));
      }
    }
  }
  return items;
};

export const createMenuEmbed = (category, page) => {
  const items = getItemsForCategory(category);
  const itemsPerPage = 5;
  const totalPages = Math.ceil(items.length / itemsPerPage) || 1;
  const start = (page - 1) * itemsPerPage;
  const pageItems = items.slice(start, start + itemsPerPage);

  const currentSub = pageItems[0]?.sub ? `— ${pageItems[0].sub.toUpperCase()}` : '';

  let menuString = '';
  pageItems.forEach((item, index) => {
    const priceString = item.prices
      ? `[S: AX$${Number(item.prices.S).toFixed(2)} | M: AX$${Number(item.prices.M).toFixed(2)} | L: AX$${Number(item.prices.L).toFixed(2)}]`
      : `AX$${Number(item.price).toFixed(2)}`;

    const extraInfo = item.member ? `*${item.items}*\n_${item.desc}_` : `*${item.desc}*`;
    menuString += `\`${start + index + 1}.\` **${item.name}** — ${priceString}\n${extraInfo}\n\n`;
  });

  return new EmbedBuilder()
    .setTitle(`📖 ${category.replace(/_/g, ' ').toUpperCase()} ${currentSub}`)
    .setDescription(menuString || '*No items in this category.*')
    .setFooter({ text: `Page ${page} of ${totalPages}` })
    .setColor('#5865f2');
};

export const getMenuButtons = (orderId) => [
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cafe:${orderId}:nav:prev_menu`).setLabel('<<').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:nav:prev`).setLabel('<').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:menu:order_trigger`).setLabel('Order Item').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:nav:next`).setLabel('>').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`cafe:${orderId}:nav:next_menu`).setLabel('>>').setStyle(ButtonStyle.Primary)
  ),
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`cafe:${orderId}:nav:back`).setLabel('🔙 Back to Terminal').setStyle(ButtonStyle.Danger)
  ),
];

export const MENU_ORDER = ['sig', 'fancy', 'coolers', 'shakes_and_frappes', 'snacks', 'desserts', 'combos'];