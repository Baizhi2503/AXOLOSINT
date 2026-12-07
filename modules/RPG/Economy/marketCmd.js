import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';
import { EMOJIS, formatAX, formatAXPlain } from '../../../core/emojis.js';
import { AttachmentBuilder } from 'discord.js';

const CATEGORY_META = {
  potions: { label: 'Potions & Elixirs', emoji: EMOJIS.potion, color: 0x00e5a0 },
  weapons: { label: 'Weapons & Cyber Gear', emoji: EMOJIS.weapon, color: 0xff5a3c },
  boxes: { label: 'Mystery Boxes (4 Tiers)', emoji: EMOJIS.box, color: 0xffb21f },
};

export class MarketCommand {
  #marketService;
  #profileService;
  #marketIndexService;

  constructor(marketService, profileService, marketIndexService = null) {
    this.#marketService = marketService;
    this.#profileService = profileService;
    this.#marketIndexService = marketIndexService;
    this.cooldown = 4;

    this.data = new SlashCommandBuilder()
      .setName('market')
      .setDescription('AXOSE exchange analytics and the rotating black-market shop')
      .addSubcommand((command) => command.setName('index').setDescription('View the AXOSE Composite Index'))
      .addSubcommand((command) => command.setName('sectors').setDescription('View AXOSE sector indices'))
      .addSubcommand((command) => command.setName('movers').setDescription('View market movers and index contributors'))
      .addSubcommand((command) => command.setName('history').setDescription('View persisted 24-hour AXOSE chart history'))
      .addSubcommand((command) => command.setName('overview').setDescription('View the complete AXOSE market overview'))
      .addSubcommand((command) => command.setName('shop').setDescription('Browse the 6-hour rotating black-market shop'));
  }

  #formatIndexNumber(value) {
    return Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  #dailyLabel(index) {
    if (index?.dailyChangePct === null || index?.dailyChangePct === undefined) return 'Insufficient persisted history for 24-hour change';
    const pct = Number(index.dailyChangePct);
    const prefix = pct > 0 ? '+' : '';
    const coverageHours = Number(index.coverageMs || 0) / (60 * 60 * 1000);
    const label = coverageHours >= 23.5 ? '24-hour' : `${coverageHours.toFixed(1)}h available`;
    return `${label}: ${prefix}${pct.toFixed(2)}% (${prefix}AX$${this.#formatIndexNumber(index.dailyChange)})`;
  }

  async #renderIndexReply(interaction) {
    const analytics = await this.#marketIndexService?.getAnalytics();
    if (!analytics?.composite) return interaction.editReply({ content: 'AXOSE is waiting for valid prices and seeded share counts for its listed companies.' });
    const index = analytics.composite;
    const contributors = [
      ...analytics.positiveContributors.slice(0, 3).map((item) => `▲ **${item.ticker}** +AX$${this.#formatIndexNumber(item.contribution)}`),
      ...analytics.negativeContributors.slice(0, 3).map((item) => `▼ **${item.ticker}** −AX$${this.#formatIndexNumber(Math.abs(item.contribution))}`),
    ];
    const embed = new BaseEmbed({
      title: 'AXOSE — AXO Stock Exchange',
      description: `**AXOSE Composite (AXOSE):** ${this.#formatIndexNumber(index.currentValue)}\n**Daily:** ${this.#dailyLabel(index)}\n**Latest tick:** ${index.changePct > 0 ? '+' : ''}${Number(index.changePct || 0).toFixed(2)}% • **Absolute:** ${index.absoluteChange > 0 ? '+' : ''}AX$${this.#formatIndexNumber(index.absoluteChange)}\n**Breadth:** ${analytics.breadth.advancing} advancing • ${analytics.breadth.declining} declining • ${analytics.breadth.unchanged} unchanged • ${analytics.breadth.total} listed`,
      color: Number(index.changePct) >= 0 ? 0x10b981 : 0xf43f5e,
      footer: `Market-cap weighted • ${index.constituentCount} valid constituents • Fictional AXOLOSINT index`,
    });
    embed.addField('Biggest Index Contributors', contributors.length ? contributors.join('\n') : 'No price contributions are available yet.', false);
    return interaction.editReply(embed.build());
  }

  async #renderSectorsReply(interaction) {
    const analytics = await this.#marketIndexService?.getAnalytics();
    const sectors = analytics?.sectors || [];
    const lines = sectors.map((sector) => {
      const pct = sector.dailyChangePct;
      const hours = Number(sector.coverageMs || 0) / (60 * 60 * 1000);
      const coverage = hours >= 23.5 ? '24h' : `${hours.toFixed(1)}h`;
      const daily = pct === null ? `${coverage} n/a` : `${coverage} ${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`;
      const tick = Number(sector.changePct || 0);
      return `**${sector.symbol}** — ${this.#formatIndexNumber(sector.currentValue)} • ${daily} • latest tick ${tick > 0 ? '+' : ''}${tick.toFixed(2)}% • ${sector.constituentCount} constituent(s)`;
    });
    const embed = new BaseEmbed({
      title: 'AXOSE Sector Indices',
      description: lines.length ? lines.join('\n') : 'Sector index history will appear after the first successful market tick.',
      color: 0x38bdf8,
      footer: 'Sectors follow the existing company metadata; small sectors use a feasible constituent cap.',
    });
    if (analytics?.bestSector && analytics?.worstSector) {
      embed.addField('Sector Leaders', `Best: **${analytics.bestSector.symbol}** (${analytics.bestSector.dailyChangePct > 0 ? '+' : ''}${analytics.bestSector.dailyChangePct.toFixed(2)}%)\nWorst: **${analytics.worstSector.symbol}** (${analytics.worstSector.dailyChangePct > 0 ? '+' : ''}${analytics.worstSector.dailyChangePct.toFixed(2)}%)`);
    }
    return interaction.editReply(embed.build());
  }

  async #renderMoversReply(interaction) {
    const analytics = await this.#marketIndexService?.getAnalytics();
    if (!analytics) return interaction.editReply({ content: 'Market mover data is unavailable until company records initialize.' });
    const renderStocks = (items) => items.length
      ? items.map((item) => `**${item.ticker}** ${item.changePct > 0 ? '+' : ''}${item.changePct.toFixed(2)}% • AX$${this.#formatIndexNumber(item.price)}`).join('\n')
      : 'No companies in this group.';
    const renderContributors = (items, sign) => items.length
      ? items.map((item) => `**${item.ticker}** ${sign}AX$${this.#formatIndexNumber(Math.abs(item.contribution))}`).join('\n')
      : 'No index contribution data yet.';
    const embed = new BaseEmbed({ title: 'AXOSE Market Movers', color: 0x38bdf8, footer: 'Company moves use the latest completed market tick.' });
    embed.addFields([
      { name: 'Top Gainers', value: renderStocks(analytics.gainers), inline: true },
      { name: 'Top Losers', value: renderStocks(analytics.losers), inline: true },
      { name: 'Positive Index Contributors', value: renderContributors(analytics.positiveContributors.slice(0, 5), '+'), inline: true },
      { name: 'Negative Index Contributors', value: renderContributors(analytics.negativeContributors.slice(0, 5), '−'), inline: true },
    ]);
    return interaction.editReply(embed.build());
  }

  async #renderHistoryReply(interaction) {
    const chart = await this.#marketIndexService?.renderHistoryChart();
    if (!chart) return interaction.editReply({ content: 'AXOSE history is not initialized yet.' });
    const filename = 'axose-history.png';
    const image = new AttachmentBuilder(chart.buffer, { name: filename });
    const embed = new BaseEmbed({
      title: 'AXOSE — Persisted Index History',
      description: `**Current:** ${this.#formatIndexNumber(chart.index.currentValue)} • **Change:** ${chart.index.changePct > 0 ? '+' : ''}${Number(chart.index.changePct || 0).toFixed(2)}% this tick\nShowing ${chart.series.length} persisted 30-minute candle(s) from the latest 24 hours.`,
      color: 0x38bdf8,
      footer: 'AXO Stock Exchange • History is never reconstructed from current prices',
    }).build().embeds[0];
    embed.setImage(`attachment://${filename}`);
    return interaction.editReply({ embeds: [embed], files: [image] });
  }

  async #renderOverviewReply(interaction) {
    const analytics = await this.#marketIndexService?.getAnalytics();
    if (!analytics?.composite) return interaction.editReply({ content: 'AXOSE is waiting for valid company prices and share counts.' });
    const index = analytics.composite;
    const movers = (items) => items.length ? items.slice(0, 3).map((item) => `**${item.ticker}** ${item.changePct > 0 ? '+' : ''}${item.changePct.toFixed(2)}%`).join('\n') : '—';
    const contributions = (items) => items.length ? items.slice(0, 3).map((item) => `**${item.ticker}** ${item.contribution > 0 ? '+' : '−'}AX$${this.#formatIndexNumber(Math.abs(item.contribution))}`).join('\n') : '—';
    const embed = new BaseEmbed({
      title: 'AXOSE — AXO Stock Exchange Overview',
      description: `**Composite:** ${this.#formatIndexNumber(index.currentValue)} • ${this.#dailyLabel(index)}\n**Absolute daily change:** ${index.dailyChange === null ? 'n/a' : `${index.dailyChange > 0 ? '+' : ''}AX$${this.#formatIndexNumber(index.dailyChange)}`}\n**Breadth:** ${analytics.breadth.advancing} advancing / ${analytics.breadth.declining} declining / ${analytics.breadth.unchanged} unchanged (${analytics.breadth.netPct === null ? 'n/a' : `${analytics.breadth.netPct > 0 ? '+' : ''}${analytics.breadth.netPct.toFixed(1)}% net`})`,
      color: 0x38bdf8,
      footer: 'Market-cap weighted • Fictional AXOLOSINT exchange index',
    });
    embed.addFields([
      { name: 'Top Gainers', value: movers(analytics.gainers), inline: true },
      { name: 'Top Losers', value: movers(analytics.losers), inline: true },
      { name: 'Positive Contributors', value: contributions(analytics.positiveContributors), inline: true },
      { name: 'Negative Contributors', value: contributions(analytics.negativeContributors), inline: true },
      { name: 'Sector Leaders', value: `Best: ${analytics.bestSector?.symbol || 'n/a'}\nWorst: ${analytics.worstSector?.symbol || 'n/a'}`, inline: true },
    ]);
    return interaction.editReply(embed.build());
  }

  async #renderShop(guildId, userId, category = 'potions') {
    const [rotation, { profile, perks }] = await Promise.all([
      this.#marketService.getCurrentRotation(guildId),
      this.#profileService.getMemberPerks(guildId, userId),
    ]);

    const isHoardTaxed = perks.topRoleCount >= 5;
    const meta = CATEGORY_META[category] || CATEGORY_META.potions;
    const catItems = rotation.items
      .filter((i) => i.category === category)
      .map((i) => (isHoardTaxed ? { ...i, price: 999999 } : i));
    const resetUnix = Math.floor(Number(rotation.expiresAt) / 1000);

    const lines = catItems.map((item) => {
      const stockBadge = item.stockLeft > 0 ? `Stock: \`${item.stockLeft}/${item.maxStock}\`` : '**SOLD OUT**';
      return `${item.name} — **${formatAXPlain(item.price)}** (${stockBadge})\n> *${item.description}*`;
    });

    const embedBuilt = new BaseEmbed({
      title: `${meta.emoji} AXOLOSINT Black Market • ${meta.label}`,
      description: [
        `**Your Wallet:** ${formatAX(profile.wallet)}  •  **Next Rotation:** <t:${resetUnix}:R>`,
        '',
        ...lines,
      ].join('\n'),
      color: meta.color,
      footer: '4 limited-stock items per category • Refreshes every 6 hours',
    }).build();

    const catSelect = new StringSelectMenuBuilder()
      .setCustomId(`market:cat:${userId}`)
      .setPlaceholder('Switch Shop Category...')
      .addOptions(
        Object.entries(CATEGORY_META).map(([key, c]) => ({
          label: c.label,
          value: key,
          emoji: c.emoji,
          default: key === category,
        }))
      );

    const buyOptions = catItems
      .filter((i) => i.stockLeft > 0)
      .map((i) => ({
        label: `${i.name} (${formatAXPlain(i.price)})`.slice(0, 100),
        description: `${i.stockLeft} left • ${i.description}`.slice(0, 100),
        value: i.id,
      }));

    const rows = [new ActionRowBuilder().addComponents(catSelect)];

    if (buyOptions.length > 0) {
      const buySelect = new StringSelectMenuBuilder()
        .setCustomId(`market:buy:${userId}:${category}`)
        .setPlaceholder('Purchase an item from this shelf...')
        .addOptions(buyOptions);
      rows.push(new ActionRowBuilder().addComponents(buySelect));
    }

    return { ...embedBuilt, components: rows };
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'AXOSE and the Black Market are only accessible inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();
    const subcommand = interaction.options.getSubcommand();
    if (subcommand === 'index') return this.#renderIndexReply(interaction);
    if (subcommand === 'sectors') return this.#renderSectorsReply(interaction);
    if (subcommand === 'movers') return this.#renderMoversReply(interaction);
    if (subcommand === 'history') return this.#renderHistoryReply(interaction);
    if (subcommand === 'overview') return this.#renderOverviewReply(interaction);
    const view = await this.#renderShop(interaction.guild.id, interaction.user.id, 'potions');
    return interaction.editReply(view);
  }

  async handleSelectMenu(interaction) {
    const [, action, ownerId, currentCat] = interaction.customId.split(':');
    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'Run `/market shop` yourself to browse and buy items!',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (action === 'cat') {
      const chosenCat = interaction.values[0];
      const view = await this.#renderShop(interaction.guild.id, ownerId, chosenCat);
      await interaction.update(view);
      return;
    }

    if (action === 'buy') {
      const itemId = interaction.values[0];
      const res = await this.#marketService.buyItem(interaction.guild.id, ownerId, itemId);

      if (!res.ok) {
        return interaction.reply({
          content: `❌ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
      }

      const updatedView = await this.#renderShop(interaction.guild.id, ownerId, currentCat || 'potions');
      await interaction.update(updatedView);
      await interaction.followUp({
        content: `✅ Purchased **1x ${res.item.name}** for **${formatAXPlain(res.item.price)}**! Use \`/inventory\` to activate or deploy it.`,
        flags: MessageFlags.Ephemeral,
      });
    }
  }
}

export class InventoryCommand {
  #marketService;
  #profileService;

  constructor(marketService, profileService) {
    this.#marketService = marketService;
    this.#profileService = profileService;
    this.cooldown = 3;

    this.data = new SlashCommandBuilder()
      .setName('inventory')
      .setDescription('View your items and active buffs, and use or deploy items directly');
  }

  async #renderInventory(guildId, userId, username) {
    const profile = await this.#profileService.getOrCreateProfile(guildId, userId);
    const invEntries = Object.entries(profile.inventory || {}).filter(([, qty]) => Number(qty) > 0);

    const invLines = invEntries.length
      ? invEntries.map(
          ([key, qty]) => `• **${this.#marketService.getItemDisplayName(key)}** (\`${key}\`) — **x${qty}**`
        )
      : ['*Your inventory is empty. Visit `/market shop` to buy potions, weapons, or mystery boxes.*'];

    const now = Date.now();
    const activeBuffs = (profile.activeBuffs || []).filter((b) => Number(b.expiresAt) > now);
    const buffLines = activeBuffs.length
      ? activeBuffs.map((b) => `• **${b.label}** — expires <t:${Math.floor(b.expiresAt / 1000)}:R>`)
      : ['*No active modifiers.*'];

    const embedBuilt = new BaseEmbed({
      title: `🎒 Operator Inventory • ${username}`,
      description: [
        `**Wallet:** ${formatAX(profile.wallet)}`,
        '',
        '**Stored Items:**',
        ...invLines,
        '',
        '**Active Modifiers:**',
        ...buffLines,
      ].join('\n'),
      color: 0xff4f9e,
      footer: 'Click Use Item below to drink potions, open crates, or deploy weapons',
    }).build();

    const components = [];
    if (invEntries.length > 0) {
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`inventory:use_btn:${userId}`)
          .setLabel('Use / Deploy Item')
          .setEmoji('⚡')
          .setStyle(ButtonStyle.Primary)
      );
      components.push(row);
    }

    return { ...embedBuilt, components };
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Inventory can only be viewed inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const view = await this.#renderInventory(
      interaction.guild.id,
      interaction.user.id,
      interaction.user.username
    );
    await interaction.editReply(view);
  }

  async handleButton(interaction) {
    const [, action, ownerId] = interaction.customId.split(':');
    if (action !== 'use_btn') return;

    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'Run `/inventory` yourself to use your items!',
        flags: MessageFlags.Ephemeral,
      });
    }

    const modal = new ModalBuilder()
      .setCustomId(`inventory:use_modal:${ownerId}`)
      .setTitle('Use or Deploy Inventory Item');

    const itemInput = new TextInputBuilder()
      .setCustomId('item_key')
      .setLabel('Item Key (from backticks in inventory)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('e.g. box_tier_1, mute_hammer, revolver')
      .setRequired(true);

    const targetInput = new TextInputBuilder()
      .setCustomId('target_user')
      .setLabel('Target User ID (weapons only)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Leave blank for potions & mystery boxes')
      .setRequired(false);

    const statInput = new TextInputBuilder()
      .setCustomId('target_stat')
      .setLabel('Stat Name (Stat Neutralizer only)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('anger, kindness, charm, intellect, or joy')
      .setRequired(false);

    modal.addComponents(
      new ActionRowBuilder().addComponents(itemInput),
      new ActionRowBuilder().addComponents(targetInput),
      new ActionRowBuilder().addComponents(statInput)
    );

    await interaction.showModal(modal);
  }

  async handleModal(interaction) {
    const [, , ownerId] = interaction.customId.split(':');
    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'This inventory prompt does not belong to you.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const rawItem = interaction.fields.getTextInputValue('item_key').trim().toLowerCase();
    const rawTarget = interaction.fields.getTextInputValue('target_user').trim();
    const statChoice = interaction.fields.getTextInputValue('target_stat').trim().toLowerCase();
    const guildId = interaction.guild.id;

    if (rawItem.startsWith('box_tier_')) {
      await interaction.deferReply();
      const res = await this.#marketService.openMysteryBox(guildId, ownerId, rawItem);
      if (!res.ok) return interaction.editReply({ content: `❌ ${res.reason}` });
      return interaction.editReply({
        content: `🎉 <@${ownerId}> opened **${res.boxName}** and received:\n${res.rewards.join('\n')}`,
      });
    }

    if (rawItem.startsWith('potion_')) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await this.#marketService.consumePotion(guildId, ownerId, rawItem);
      if (!res.ok) return interaction.editReply({ content: `❌ ${res.reason}` });
      return interaction.editReply({ content: res.summary });
    }

    const cleanWeapon = rawItem.replace(/^weapon_/, '');
    if (cleanWeapon === 'revive_token') {
      return interaction.reply({
        content: '🕊️ Use `/revive` or the button in your Death DM when you are a Ghost!',
        flags: MessageFlags.Ephemeral,
      });
    }

    const targetMatch = rawTarget.match(/^(?:<@!?)?(\d{17,20})>?$/);
    if (!targetMatch) {
      return interaction.reply({
        content: '❌ Enter a valid Discord User ID for the weapon target!',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();
    const res = await this.#marketService.useWeapon(
      interaction.client,
      guildId,
      ownerId,
      targetMatch[1],
      cleanWeapon,
      statChoice
    );

    if (!res.ok) return interaction.editReply({ content: `❌ ${res.reason}` });
    await interaction.editReply({
      content: res.publicMsg,
      allowedMentions: { users: [ownerId, targetMatch[1]] },
    });
  }
}
