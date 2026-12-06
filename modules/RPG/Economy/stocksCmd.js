import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';
import { EMOJIS, formatAX, formatAXPlain } from '../../../core/emojis.js';
import { round1 } from '../Profile/profileService.js';
import { PortfolioHistoryRenderer } from './portfolioHistoryRenderer.js';

export class StocksCommand {
  #stockService;
  #profileService;

  constructor(stockService, profileService) {
    this.#stockService = stockService;
    this.#profileService = profileService;
    this.cooldown = 4;

    this.data = new SlashCommandBuilder()
      .setName('stocks')
      .setDescription('View the 15 cybersecurity companies, live rates, portfolio P&L, and trade shares');
  }

  async #buildBoard(guildId, userId) {
    const [stocks, profile] = await Promise.all([
      this.#stockService.getAllStocks(),
      this.#profileService.getOrCreateProfile(guildId, userId),
    ]);

    const portfolio = profile.portfolio || {};
    let portfolioValue = 0;

    const lines = stocks.map((s) => {
      const owned = Number(portfolio[s.ticker] || 0);
      portfolioValue += owned * s.price;
      const trendIcon =
        s.changePct > 0 ? EMOJIS.stockUp : s.changePct < 0 ? EMOJIS.stockDown : EMOJIS.stockFlat;
      const pctText =
        s.changePct > 0
          ? `+${s.changePct.toFixed(1)}%`
          : s.changePct < 0
            ? `${s.changePct.toFixed(1)}%`
            : '0.0%';

      return `${trendIcon} \`${s.ticker}\` **${s.name}** — \`AX$${s.price.toFixed(1)}\` (${pctText}) • Owned: **${owned}**`;
    });

    const embedBuilt = new BaseEmbed({
      title: '📈 AXOLOSINT Cyber Stock Exchange (15 Listed Firms)',
      description: [
        `**Wallet:** ${formatAX(profile.wallet)}  •  **Holdings Value:** ${formatAX(round1(portfolioValue))}`,
        '',
        ...lines,
      ].join('\n'),
      color: 0x38bdf8,
      footer: 'Click Buy, Sell, or Portfolio below • Rates update hourly',
    }).build();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`stocks:buy:${userId}`)
        .setLabel('Buy Shares')
        .setEmoji(EMOJIS.stockUp)
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`stocks:sell:${userId}`)
        .setLabel('Sell Shares')
        .setEmoji(EMOJIS.stockDown)
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`stocks:portfolio:${userId}`)
        .setLabel('My Portfolio')
        .setEmoji('📊')
        .setStyle(ButtonStyle.Primary)
    );

    return { ...embedBuilt, components: [row] };
  }

  async #buildPortfolio(guildId, userId, username) {
    const [stocks, { profile, perks }] = await Promise.all([
      this.#stockService.getAllStocks(),
      this.#profileService.getMemberPerks(guildId, userId),
    ]);

    const portfolio = profile.portfolio || {};
    const portfolioCost = profile.portfolioCost || {};
    const sellFactor = Math.min(1.0, 0.95 + (perks.stockEdgePct / 100) * 0.25);

    let totalInvested = 0;
    let totalCurrentVal = 0;
    let totalNetLiquidation = 0;
    const rows = [];

    for (const s of stocks) {
      const qty = Number(portfolio[s.ticker] || 0);
      if (qty <= 0) continue;

      const costBasis = round1(Number(portfolioCost[s.ticker] ?? qty * s.price));
      const avgBuy = round1(costBasis / qty);
      const currentVal = round1(qty * s.price);
      const netSellVal = round1(currentVal * sellFactor);
      const pnl = round1(currentVal - costBasis);
      const pnlPct = costBasis > 0 ? round1((pnl / costBasis) * 100) : 0;

      totalInvested = round1(totalInvested + costBasis);
      totalCurrentVal = round1(totalCurrentVal + currentVal);
      totalNetLiquidation = round1(totalNetLiquidation + netSellVal);

      const icon = pnl > 0 ? EMOJIS.stockUp : pnl < 0 ? EMOJIS.stockDown : EMOJIS.stockFlat;
      const sign = pnl > 0 ? '+' : '';

      rows.push(
        `${icon} \`${s.ticker}\` **${s.name}** (**${qty}** sh)\n` +
        `> Avg Buy: \`AX$${avgBuy.toFixed(1)}\` → Now: \`AX$${s.price.toFixed(1)}\` • Value: **${formatAXPlain(currentVal)}** (**${sign}AX$${pnl.toFixed(1)}** / **${sign}${pnlPct.toFixed(1)}%**)`
      );
    }

    const totalPnl = round1(totalCurrentVal - totalInvested);
    const totalPnlPct = totalInvested > 0 ? round1((totalPnl / totalInvested) * 100) : 0;
    const totalSign = totalPnl > 0 ? '+' : '';
    const summaryColor = totalPnl > 0 ? 0x00e5a0 : totalPnl < 0 ? 0xff5a3c : 0x38bdf8;

    const embedBuilt = new BaseEmbed({
      title: `📊 Operator Stock Portfolio • ${username}`,
      description: rows.length
        ? [
            `**Liquid Wallet:** ${formatAX(profile.wallet)}`,
            `**Cost Basis:** \`AX$${totalInvested.toFixed(1)}\`  •  **Market Value:** \`AX$${totalCurrentVal.toFixed(1)}\`  •  **Est. Sell Payout:** \`AX$${totalNetLiquidation.toFixed(1)}\``,
            `**Unrealized P&L:** **${totalSign}AX$${totalPnl.toFixed(1)}** (**${totalSign}${totalPnlPct.toFixed(1)}%**)`,
            '',
            ...rows,
          ].join('\n')
        : [
            `**Liquid Wallet:** ${formatAX(profile.wallet)}`,
            '',
            '*You currently hold 0 shares. Click **Buy Shares** on `/stocks` to start investing!*',
          ].join('\n'),
      color: summaryColor,
      footer: `Intellect Sell Factor: ${(sellFactor * 100).toFixed(1)}% • Click Refresh or History`,
    }).build();

    const actionRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`stocks:portfolio:${userId}`)
        .setLabel('Refresh')
        .setEmoji('🔄')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`stocks:history:${userId}:7r`)
        .setLabel('History')
        .setEmoji('📉')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`stocks:buy:${userId}`)
        .setLabel('Buy Shares')
        .setEmoji(EMOJIS.stockUp)
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`stocks:sell:${userId}`)
        .setLabel('Sell Shares')
        .setEmoji(EMOJIS.stockDown)
        .setStyle(ButtonStyle.Danger)
    );

    return { ...embedBuilt, components: [actionRow] };
  }

  async #buildPortfolioHistoryView(guildId, userId, username, range = '7r') {
    const history = await this.#stockService.getPortfolioHistory(guildId, userId, range);
    const sign = history.delta > 0 ? '+' : '';
    const icon = history.delta > 0 ? EMOJIS.stockUp : history.delta < 0 ? EMOJIS.stockDown : EMOJIS.stockFlat;
    const rangeLabel = range === '30r' ? '30 Rotations' : '7 Rotations';

    const chart = await new PortfolioHistoryRenderer().render({
      username,
      range,
      ...history,
    });

    const embedBuilt = new BaseEmbed({
      title: `📉 Portfolio Performance (${rangeLabel}) • ${username}`,
      description: [
        `${icon} **Equity Change (${rangeLabel}):** **${sign}AX$${history.delta.toFixed(1)}** (**${sign}${history.deltaPct.toFixed(1)}%**)`,
        `**Start Equity:** \`AX$${history.startVal.toFixed(1)}\`  •  **Current Equity:** \`AX$${history.currentVal.toFixed(1)}\``,
        `**Period Peak:** \`AX$${history.highVal.toFixed(1)}\`  •  **Period Trough:** \`AX$${history.lowVal.toFixed(1)}\``,
        `**Liquid Wallet:** ${formatAX(history.wallet)}  •  **Holdings Value:** ${formatAX(round1(history.currentVal - history.wallet))}`,
      ].join('\n'),
      color: history.delta >= 0 ? 0x00e5a0 : 0xff5a3c,
      footer: `AXOLOSINT • ${history.points.length} snapshot(s) plotted`,
    }).build();

    embedBuilt.embeds[0].setImage('attachment://axo-portfolio-history.png');
    embedBuilt.files.push(chart);

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`stocks:history:${userId}:7r`)
        .setLabel('7 Rotations')
        .setStyle(range === '7r' ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`stocks:history:${userId}:30r`)
        .setLabel('30 Rotations')
        .setStyle(range === '30r' ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`stocks:portfolio:${userId}`)
        .setLabel('Holdings')
        .setEmoji('📊')
        .setStyle(ButtonStyle.Success)
    );

    return { ...embedBuilt, components: [row] };
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'The Stock Exchange is only accessible inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();
    const board = await this.#buildBoard(interaction.guild.id, interaction.user.id);
    await interaction.editReply(board);
  }

  async handleButton(interaction) {
    const [, action, ownerId, extra] = interaction.customId.split(':');

    if (action === 'portfolio') {
      const portfolioView = await this.#buildPortfolio(
        interaction.guild.id,
        interaction.user.id,
        interaction.user.username
      );

      if (interaction.message.flags?.has(MessageFlags.Ephemeral)) {
        return interaction.update(portfolioView);
      }
      return interaction.reply({
        ...portfolioView,
        flags: MessageFlags.Ephemeral,
      });
    }

    if (action === 'history') {
      const range = ['7d', '30d', 'all'].includes(extra) ? extra : '7d';
      const view = await this.#buildPortfolioHistoryView(
        interaction.guild.id,
        interaction.user.id,
        interaction.user.username,
        range
      );

      if (interaction.message.flags?.has(MessageFlags.Ephemeral)) {
        return interaction.update(view);
      }
      return interaction.reply({
        ...view,
        flags: MessageFlags.Ephemeral,
      });
    }

    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'Run `/stocks` yourself to open your own trading terminal!',
        flags: MessageFlags.Ephemeral,
      });
    }

    const isBuy = action === 'buy';
    const modal = new ModalBuilder()
      .setCustomId(`stocks:modal:${action}:${ownerId}`)
      .setTitle(isBuy ? 'Buy Cybersecurity Shares' : 'Sell Cybersecurity Shares');

    const companyInput = new TextInputBuilder()
      .setCustomId('company_name')
      .setLabel('Company Name or Ticker (e.g. NBYT)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('NBYT or NullByte')
      .setMinLength(2)
      .setMaxLength(40)
      .setRequired(true);

    const qtyInput = new TextInputBuilder()
      .setCustomId('share_qty')
      .setLabel('Number of Shares (1 – 99)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('10')
      .setMinLength(1)
      .setMaxLength(2)
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(companyInput),
      new ActionRowBuilder().addComponents(qtyInput)
    );

    await interaction.showModal(modal);
  }

  async handleModal(interaction) {
    const [, , tradeSide, ownerId] = interaction.customId.split(':');
    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'This trading modal does not belong to you.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const companyName = interaction.fields.getTextInputValue('company_name').trim();
    const rawQty = interaction.fields.getTextInputValue('share_qty').trim();
    const qty = Number(rawQty);

    if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
      return interaction.editReply({
        content: '❌ Invalid quantity. Enter a whole number between **1** and **99**.',
      });
    }

    if (tradeSide === 'buy') {
      const res = await this.#stockService.buyShares(interaction.guild.id, ownerId, companyName, qty);
      if (!res.ok) {
        return interaction.editReply({ content: `❌ ${res.reason}` });
      }

      await interaction.editReply({
        content: `${EMOJIS.stockUp} **Order Filled!** Bought **${res.qty}x ${res.stock.ticker}** (${res.stock.name}) for **AX$${res.totalCost.toFixed(1)}**.\nRemaining Wallet: ${formatAX(res.newWallet)}`,
      });
      return;
    }

    const res = await this.#stockService.sellShares(interaction.guild.id, ownerId, companyName, qty);
    if (!res.ok) {
      return interaction.editReply({ content: `❌ ${res.reason}` });
    }

    await interaction.editReply({
      content: `${EMOJIS.stockDown} **Shares Sold!** Sold **${res.qty}x ${res.stock.ticker}** (${res.stock.name}) for **AX$${res.payout.toFixed(1)}**.\nNew Wallet: ${formatAX(res.newWallet)}`,
    });
  }
}
