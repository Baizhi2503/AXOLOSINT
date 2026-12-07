import {
  ActionRowBuilder,
  AttachmentBuilder,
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
import { EMOJIS, formatAX } from '../../../core/emojis.js';
import { calculatePortfolio, formatCurrency, formatPercentage, formatSignedCurrency } from './portfolioMath.js';
import { PortfolioHistoryRenderer } from './portfolioHistoryRenderer.js';

const HOLDINGS_PER_PAGE = 6;

export class StocksCommand {
  #stockService;
  #profileService;
  #marketIndexService;

  constructor(stockService, profileService, marketIndexService = null) {
    this.#stockService = stockService;
    this.#profileService = profileService;
    this.#marketIndexService = marketIndexService;
    this.cooldown = 4;

    this.data = new SlashCommandBuilder()
      .setName('stocks')
      .setDescription('View 30 listed companies, live rates, portfolio P&L, and trade shares');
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
      title: '📈 AXOLOSINT Stock Exchange (30 Listed Companies)',
      description: [
        `**Wallet:** ${formatAX(profile.wallet)}  •  **Holdings Value:** ${formatCurrency(portfolioValue)}`,
        '',
        ...lines,
      ].join('\n'),
      color: 0x38bdf8,
      footer: 'Click Buy, Sell, or Portfolio below • Market rotates every 30 minutes',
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
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`stocks:analyze:${userId}`)
        .setLabel('Company Analysis')
        .setEmoji('🔎')
        .setStyle(ButtonStyle.Secondary)
    );

    return { ...embedBuilt, components: [row] };
  }

  async #buildPortfolio(guildId, userId, user, requestedPage = 0) {
    const [stocks, { profile, perks }] = await Promise.all([
      this.#stockService.getAllStocks(),
      this.#profileService.getMemberPerks(guildId, userId),
    ]);
    const metrics = calculatePortfolio(stocks, profile, perks.stockEdgePct);
    const pageCount = Math.max(1, Math.ceil(metrics.positions.length / HOLDINGS_PER_PAGE));
    const page = Math.max(0, Math.min(pageCount - 1, Number(requestedPage) || 0));
    const visible = metrics.positions.slice(page * HOLDINGS_PER_PAGE, (page + 1) * HOLDINGS_PER_PAGE);
    const color = metrics.unrealizedPnl > 0 ? 0x00e5a0 : metrics.unrealizedPnl < 0 ? 0xff5a3c : 0x38bdf8;
    const username = user?.username || 'Operator';
    const avatar = user?.displayAvatarURL?.({ size: 128 });
    const embed = new BaseEmbed({
      title: avatar ? 'AXOLOSINT | STOCK PORTFOLIO' : `AXOLOSINT | STOCK PORTFOLIO • ${username}`,
      color,
      footer: `Sell Multiplier: ${(metrics.sellFactor * 100).toFixed(1)}% • Holdings page ${page + 1}/${pageCount}`,
    });
    embed.addFields([
      { name: 'Liquid Wallet', value: formatCurrency(metrics.wallet), inline: true },
      { name: 'Holdings Market Value', value: formatCurrency(metrics.holdingsValue), inline: true },
      { name: 'Total Portfolio Equity', value: formatCurrency(metrics.totalEquity), inline: true },
      { name: 'Cost Basis', value: formatCurrency(metrics.costBasis), inline: true },
      { name: 'Unrealized P&L', value: `${formatSignedCurrency(metrics.unrealizedPnl)} (${formatPercentage(metrics.unrealizedPnlPct)})`, inline: true },
      { name: 'Estimated Sell Payout', value: formatCurrency(metrics.estimatedSellPayout), inline: true },
    ]);

    if (metrics.positions.length === 0) {
      embed.addField('Holdings', 'You currently hold no shares. Use **Buy Shares** to add a position.', false);
    } else {
      embed.addField('Holdings', `Page ${page + 1} of ${pageCount} • ${metrics.positions.length} position(s)`, false);
      for (const position of visible) {
        const icon = position.pnl > 0 ? EMOJIS.stockUp : position.pnl < 0 ? EMOJIS.stockDown : EMOJIS.stockFlat;
        embed.addField(
          `${icon} ${position.ticker} | ${position.name} • ${position.quantity} shares`,
          `Average Buy: ${formatCurrency(position.averageBuy)} • Current Price: ${formatCurrency(position.currentPrice)}\nMarket Value: ${formatCurrency(position.marketValue)}\nUnrealized P&L: ${formatSignedCurrency(position.pnl)} (${formatPercentage(position.pnlPct)})`,
          false
        );
      }
    }

    const embedBuilt = embed.build();
    if (avatar) embedBuilt.embeds[0].setAuthor({ name: username, iconURL: avatar });
    const rows = [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`stocks:portfolio:${userId}:${page}`).setLabel('Refresh').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`stocks:history:${userId}:7r`).setLabel('History').setEmoji('📈').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`stocks:buy:${userId}`).setLabel('Buy Shares').setEmoji(EMOJIS.stockUp).setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`stocks:sell:${userId}`).setLabel('Sell Shares').setEmoji(EMOJIS.stockDown).setStyle(ButtonStyle.Danger)
    )];
    if (visible.length) {
      const stockSelect = new StringSelectMenuBuilder()
        .setCustomId(`stocks:position:${userId}:${page}`)
        .setPlaceholder('View an owned position')
        .addOptions(visible.map((position) => ({
          label: `${position.ticker} — ${position.quantity} shares`.slice(0, 100),
          description: `${position.name} • ${formatCurrency(position.marketValue)}`.slice(0, 100),
          value: position.ticker,
        })));
      rows.push(new ActionRowBuilder().addComponents(stockSelect));
    }
    if (pageCount > 1) {
      rows.push(new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`stocks:portfolioPage:${userId}:${page - 1}`).setLabel('Previous').setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
        new ButtonBuilder().setCustomId(`stocks:portfolioPage:${userId}:${page + 1}`).setLabel('Next').setStyle(ButtonStyle.Secondary).setDisabled(page >= pageCount - 1)
      ));
    }
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`stocks:axose:${userId}:overview`).setLabel('Overview').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`stocks:axose:${userId}:index`).setLabel('Index').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`stocks:axose:${userId}:sectors`).setLabel('Sectors').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`stocks:axose:${userId}:movers`).setLabel('Movers').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`stocks:axose:${userId}:history`).setLabel('AXOSE Chart').setStyle(ButtonStyle.Secondary)
      )
    );
    return { ...embedBuilt, components: rows };
  }

  #buildCompanyAnalysis(analysis) {
    const { stock, fundamentals, valuation, earnings } = analysis;
    const ttm = fundamentals.ttm || {};
    const balance = fundamentals.balance || {};
    const investor = fundamentals.investor || {};
    const scores = fundamentals.scores || {};
    const validNumber = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
    const money = (value) => validNumber(value) ? formatCurrency(Number(value)) : 'N/M';
    const ratio = (value) => validNumber(value) ? `${Number(value).toFixed(2)}x` : 'N/M';
    const percent = (value) => validNumber(value) ? formatPercentage(Number(value)) : 'N/M';
    const reports = earnings.length
      ? earnings.slice(0, 3).map((report) => {
        const surprise = Number(report.surprise?.compositePct || 0);
        return `**${report.periodId}** • EPS ${money(report.actual?.eps)} vs ${money(report.expected?.eps)} expected • surprise ${surprise > 0 ? '+' : ''}${surprise.toFixed(1)}%`;
      }).join('\n')
      : 'No published earnings reports yet. The first report is scheduled for the next simulated quarter.';

    const embed = new BaseEmbed({
      title: `🏢 ${stock.ticker} • ${stock.name}`,
      description: `**FICTIONAL COMPANY FINANCIAL SIMULATION** • ${stock.sector}\nMarket price: ${formatCurrency(stock.price)} • Financials are updated on scheduled quarterly reports.`,
      color: 0x38bdf8,
      footer: `Fundamentals updated <t:${Math.floor(new Date(fundamentals.updatedAt).getTime() / 1000)}:R> • Not real-world financial data`,
    });
    embed.addFields([
      {
        name: 'Trailing 12-Month Income',
        value: `Revenue: ${money(ttm.revenue)}\nOperating expenses: ${money(ttm.operatingExpenses)}\nOperating profit: ${money(ttm.operatingProfit)}\nNet profit: ${money(ttm.netProfit)}\nEPS: ${money(ttm.eps)}`,
        inline: true,
      },
      {
        name: 'Balance Sheet',
        value: `Cash: ${money(balance.cash)}\nDebt: ${money(balance.debt)}\nAssets: ${money(balance.totalAssets)}\nLiabilities: ${money(balance.totalLiabilities)}\nBook equity: ${money(balance.equity)}`,
        inline: true,
      },
      {
        name: 'Ratios & Valuation',
        value: `Net margin: ${percent(ttm.revenue > 0 ? (ttm.netProfit / ttm.revenue) * 100 : null)}\nRevenue growth: ${percent(ttm.revenueGrowthPct)}\nP/E: ${ratio(valuation?.peRatio)}\nBook value/share: ${money(valuation?.bookValuePerShare)}\nP/B: ${ratio(valuation?.pbRatio)}\nIntrinsic estimate: ${money(valuation?.intrinsicValue)} (${valuation?.classification || 'unavailable'})`,
        inline: true,
      },
      {
        name: 'Investor Outlook',
        value: `Analyst outlook: **${investor.analystRating || 'Hold'}**\nConfidence: ${Number(investor.confidence || 0).toFixed(1)}/100 • Reputation: ${Number(investor.reputation || 0).toFixed(1)}/100\nFinancial health: ${Number(scores.financialHealthScore || 0).toFixed(1)}/100 • Risk: ${Number(scores.riskScore || 0).toFixed(1)}/100\nNext report: <t:${Math.floor(new Date(fundamentals.nextReportAt).getTime() / 1000)}:R>`,
        inline: true,
      },
      {
        name: `Management Guidance • ${fundamentals.guidance?.nextPeriodId || 'Next Period'}`,
        value: `Expected revenue: ${money(fundamentals.guidance?.expectedRevenue)}\nExpected EPS: ${money(fundamentals.guidance?.expectedEps)}\nRevenue growth outlook: ${percent(fundamentals.guidance?.revenueGrowthPct)}`,
        inline: true,
      },
      { name: 'Recent Earnings', value: reports, inline: false },
    ]);
    return embed.build();
  }

  async #buildPortfolioHistoryView(guildId, userId, user, range = '7r', metric = 'equity') {
    const normalizedRange = ['7r', '30r', 'all'].includes(range) ? range : '7r';
    const normalizedMetric = metric === 'holdings' ? 'holdings' : 'equity';
    const history = await this.#stockService.getPortfolioHistory(guildId, userId, normalizedRange);
    const values = history.points.map((point) => normalizedMetric === 'holdings' ? point.holdingsValue : point.value);
    const startVal = values[0] ?? 0;
    const currentVal = values.at(-1) ?? 0;
    const delta = Number((currentVal - startVal).toFixed(1));
    const deltaPct = startVal > 0 ? (delta / startVal) * 100 : 0;
    const icon = delta > 0 ? EMOJIS.stockUp : delta < 0 ? EMOJIS.stockDown : EMOJIS.stockFlat;
    const rangeLabel = normalizedRange === 'all' ? 'All Available' : normalizedRange === '30r' ? '30 Snapshots' : '7 Snapshots';
    const chart = await new PortfolioHistoryRenderer().render({
      username: user?.username,
      range: normalizedRange,
      metric: normalizedMetric,
      ...history,
      startVal,
      currentVal,
      delta,
      deltaPct,
    });
    const embed = new BaseEmbed({
      title: `${normalizedMetric === 'holdings' ? 'HOLDINGS VALUE' : 'TOTAL EQUITY'} • ${rangeLabel.toUpperCase()}`,
      description: `${icon} **${normalizedMetric === 'holdings' ? 'Holdings Value' : 'Total Equity'}:** ${formatCurrency(currentVal)} • **Change:** ${formatSignedCurrency(delta)} (${formatPercentage(deltaPct)})\n**Wallet:** ${formatCurrency(history.wallet)} • **Holdings:** ${formatCurrency(history.holdingsValue)}`,
      color: delta > 0 ? 0x00e5a0 : delta < 0 ? 0xff5a3c : 0x38bdf8,
      footer: `${history.storedCount} stored snapshot(s)${history.liveIncluded ? ' + current live mark' : ''} plotted • Starting ${formatCurrency(startVal)}`,
    });
    const embedBuilt = embed.build();
    const avatar = user?.displayAvatarURL?.({ size: 128 });
    if (avatar) embedBuilt.embeds[0].setAuthor({ name: user.username || 'Operator', iconURL: avatar });
    embedBuilt.embeds[0].setImage('attachment://axo-portfolio-history.png');
    embedBuilt.files.push(chart);

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`stocks:history:${userId}:7r:${normalizedMetric}`).setLabel('7R').setStyle(normalizedRange === '7r' ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`stocks:history:${userId}:30r:${normalizedMetric}`).setLabel('30R').setStyle(normalizedRange === '30r' ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`stocks:history:${userId}:all:${normalizedMetric}`).setLabel('ALL').setStyle(normalizedRange === 'all' ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`stocks:history:${userId}:${normalizedRange}:${normalizedMetric === 'equity' ? 'holdings' : 'equity'}`).setLabel(normalizedMetric === 'equity' ? 'Holdings Value' : 'Total Equity').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`stocks:portfolio:${userId}:0`).setLabel('Back').setEmoji('📊').setStyle(ButtonStyle.Success)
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

  async #buildAxoseView(userId, viewType) {
    const fmt = (v) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dailyLabel = (index) => {
      if (index?.dailyChangePct === null || index?.dailyChangePct === undefined) return 'Insufficient persisted history for 24-hour change';
      const pct = Number(index.dailyChangePct);
      const prefix = pct > 0 ? '+' : '';
      const coverageHours = Number(index.coverageMs || 0) / (60 * 60 * 1000);
      const label = coverageHours >= 23.5 ? '24-hour' : `${coverageHours.toFixed(1)}h available`;
      return `${label}: ${prefix}${pct.toFixed(2)}% (${prefix}AX$${fmt(index.dailyChange)})`;
    };

    const backRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`stocks:portfolio:${userId}:0`).setLabel('Back to Portfolio').setEmoji('📊').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`stocks:axose:${userId}:overview`).setLabel('Overview').setStyle(viewType === 'overview' ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`stocks:axose:${userId}:index`).setLabel('Index').setStyle(viewType === 'index' ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`stocks:axose:${userId}:sectors`).setLabel('Sectors').setStyle(viewType === 'sectors' ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`stocks:axose:${userId}:movers`).setLabel('Movers').setStyle(viewType === 'movers' ? ButtonStyle.Success : ButtonStyle.Secondary)
    );
    const chartRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`stocks:axose:${userId}:history`).setLabel('AXOSE Chart').setStyle(viewType === 'history' ? ButtonStyle.Success : ButtonStyle.Secondary)
    );

    if (viewType === 'history') {
      const chart = await this.#marketIndexService?.renderHistoryChart();
      if (!chart) return { content: 'AXOSE history is not initialized yet.', embeds: [], files: [], components: [backRow, chartRow] };
      const filename = 'axose-history.png';
      const image = new AttachmentBuilder(chart.buffer, { name: filename });
      const embed = new BaseEmbed({
        title: 'AXOSE — Persisted Index History',
        description: `**Current:** ${fmt(chart.index.currentValue)} • **Change:** ${chart.index.changePct > 0 ? '+' : ''}${Number(chart.index.changePct || 0).toFixed(2)}% this tick\nShowing ${chart.series.length} persisted 30-minute candle(s) from the latest 24 hours.`,
        color: 0x38bdf8,
        footer: 'AXO Stock Exchange • History is never reconstructed from current prices',
      }).build().embeds[0];
      embed.setImage(`attachment://${filename}`);
      return { embeds: [embed], files: [image], components: [backRow, chartRow] };
    }

    const analytics = await this.#marketIndexService?.getAnalytics();
    if (!analytics?.composite) return { content: 'AXOSE is waiting for valid company prices and seeded share counts.', embeds: [], files: [], components: [backRow, chartRow] };

    if (viewType === 'index') {
      const index = analytics.composite;
      const contributors = [
        ...analytics.positiveContributors.slice(0, 3).map((i) => `▲ **${i.ticker}** +AX$${fmt(i.contribution)}`),
        ...analytics.negativeContributors.slice(0, 3).map((i) => `▼ **${i.ticker}** −AX$${fmt(Math.abs(i.contribution))}`),
      ];
      const embed = new BaseEmbed({
        title: 'AXOSE — AXO Stock Exchange',
        description: `**AXOSE Composite (AXOSE):** ${fmt(index.currentValue)}\n**Daily:** ${dailyLabel(index)}\n**Latest tick:** ${index.changePct > 0 ? '+' : ''}${Number(index.changePct || 0).toFixed(2)}% • **Absolute:** ${index.absoluteChange > 0 ? '+' : ''}AX$${fmt(index.absoluteChange)}\n**Breadth:** ${analytics.breadth.advancing} advancing • ${analytics.breadth.declining} declining • ${analytics.breadth.unchanged} unchanged • ${analytics.breadth.total} listed`,
        color: Number(index.changePct) >= 0 ? 0x10b981 : 0xf43f5e,
        footer: `Market-cap weighted • ${index.constituentCount} valid constituents • Fictional AXOLOSINT index`,
      });
      embed.addField('Biggest Index Contributors', contributors.length ? contributors.join('\n') : 'No price contributions are available yet.', false);
      return { ...embed.build(), files: [], components: [backRow, chartRow] };
    }

    if (viewType === 'sectors') {
      const lines = (analytics.sectors || []).map((s) => {
        const pct = s.dailyChangePct;
        const hours = Number(s.coverageMs || 0) / (60 * 60 * 1000);
        const coverage = hours >= 23.5 ? '24h' : `${hours.toFixed(1)}h`;
        const daily = pct === null ? `${coverage} n/a` : `${coverage} ${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`;
        const tick = Number(s.changePct || 0);
        return `**${s.symbol}** — ${fmt(s.currentValue)} • ${daily} • latest tick ${tick > 0 ? '+' : ''}${tick.toFixed(2)}% • ${s.constituentCount} constituent(s)`;
      });
      const embed = new BaseEmbed({
        title: 'AXOSE Sector Indices',
        description: lines.length ? lines.join('\n') : 'Sector index history will appear after the first successful market tick.',
        color: 0x38bdf8,
        footer: 'Sectors follow the existing company metadata; small sectors use a feasible constituent cap.',
      });
      if (analytics.bestSector && analytics.worstSector) {
        embed.addField('Sector Leaders', `Best: **${analytics.bestSector.symbol}** (${analytics.bestSector.dailyChangePct > 0 ? '+' : ''}${analytics.bestSector.dailyChangePct.toFixed(2)}%)\nWorst: **${analytics.worstSector.symbol}** (${analytics.worstSector.dailyChangePct > 0 ? '+' : ''}${analytics.worstSector.dailyChangePct.toFixed(2)}%)`);
      }
      return { ...embed.build(), files: [], components: [backRow, chartRow] };
    }

    if (viewType === 'movers') {
      const renderStocks = (items) => items.length ? items.map((i) => `**${i.ticker}** ${i.changePct > 0 ? '+' : ''}${i.changePct.toFixed(2)}% • AX$${fmt(i.price)}`).join('\n') : 'No companies in this group.';
      const renderContribs = (items, sign) => items.length ? items.map((i) => `**${i.ticker}** ${sign}AX$${fmt(Math.abs(i.contribution))}`).join('\n') : 'No index contribution data yet.';
      const embed = new BaseEmbed({ title: 'AXOSE Market Movers', color: 0x38bdf8, footer: 'Company moves use the latest completed market tick.' });
      embed.addFields([
        { name: 'Top Gainers', value: renderStocks(analytics.gainers), inline: true },
        { name: 'Top Losers', value: renderStocks(analytics.losers), inline: true },
        { name: 'Positive Index Contributors', value: renderContribs(analytics.positiveContributors.slice(0, 5), '+'), inline: true },
        { name: 'Negative Index Contributors', value: renderContribs(analytics.negativeContributors.slice(0, 5), '−'), inline: true },
      ]);
      return { ...embed.build(), files: [], components: [backRow, chartRow] };
    }

    const index = analytics.composite;
    const movers = (items) => items.length ? items.slice(0, 3).map((i) => `**${i.ticker}** ${i.changePct > 0 ? '+' : ''}${i.changePct.toFixed(2)}%`).join('\n') : '—';
    const contribs = (items) => items.length ? items.slice(0, 3).map((i) => `**${i.ticker}** ${i.contribution > 0 ? '+' : '−'}AX$${fmt(Math.abs(i.contribution))}`).join('\n') : '—';
    const embed = new BaseEmbed({
      title: 'AXOSE — AXO Stock Exchange Overview',
      description: `**Composite:** ${fmt(index.currentValue)} • ${dailyLabel(index)}\n**Absolute daily change:** ${index.dailyChange === null ? 'n/a' : `${index.dailyChange > 0 ? '+' : ''}AX$${fmt(index.dailyChange)}`}\n**Breadth:** ${analytics.breadth.advancing} advancing / ${analytics.breadth.declining} declining / ${analytics.breadth.unchanged} unchanged (${analytics.breadth.netPct === null ? 'n/a' : `${analytics.breadth.netPct > 0 ? '+' : ''}${analytics.breadth.netPct.toFixed(1)}% net`})`,
      color: 0x38bdf8,
      footer: 'Market-cap weighted • Fictional AXOLOSINT exchange index',
    });
    embed.addFields([
      { name: 'Top Gainers', value: movers(analytics.gainers), inline: true },
      { name: 'Top Losers', value: movers(analytics.losers), inline: true },
      { name: 'Positive Contributors', value: contribs(analytics.positiveContributors), inline: true },
      { name: 'Negative Contributors', value: contribs(analytics.negativeContributors), inline: true },
      { name: 'Sector Leaders', value: `Best: ${analytics.bestSector?.symbol || 'n/a'}\nWorst: ${analytics.worstSector?.symbol || 'n/a'}`, inline: true },
    ]);
    return { ...embed.build(), files: [], components: [backRow, chartRow] };
  }

  async handleButton(interaction) {
    const [, action, ownerId, extra, metric = 'equity'] = interaction.customId.split(':');
    if (!interaction.guild || interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'This stock view belongs to another operator. Run `/stocks` to open your own.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (action === 'analyze') {
      const modal = new ModalBuilder()
        .setCustomId(`stocks:modal:analysis:${ownerId}`)
        .setTitle('Company Financial Analysis');
      const tickerInput = new TextInputBuilder()
        .setCustomId('company_ticker')
        .setLabel('Company ticker (for example, DCAI)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('DCAI')
        .setMinLength(2)
        .setMaxLength(8)
        .setRequired(true);
      modal.addComponents(new ActionRowBuilder().addComponents(tickerInput));
      return interaction.showModal(modal);
    }

    if (action === 'portfolio' || action === 'portfolioPage') {
      const page = action === 'portfolioPage' ? extra : (extra || 0);
      const portfolioView = await this.#buildPortfolio(interaction.guild.id, ownerId, interaction.user, page);
      if (interaction.message.flags?.has(MessageFlags.Ephemeral)) return interaction.update(portfolioView);
      return interaction.reply({ ...portfolioView, flags: MessageFlags.Ephemeral });
    }

    if (action === 'axose') {
      await interaction.deferUpdate();
      const view = await this.#buildAxoseView(ownerId, extra || 'overview');
      return interaction.editReply({ ...view, attachments: [] });
    }

    if (action === 'history') {
      const range = ['7r', '30r', 'all'].includes(extra) ? extra : '7r';
      const view = await this.#buildPortfolioHistoryView(interaction.guild.id, ownerId, interaction.user, range, metric);
      if (interaction.message.flags?.has(MessageFlags.Ephemeral)) return interaction.update(view);
      return interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
    }

    const isBuy = action === 'buy';
    if (!isBuy && action !== 'sell') {
      return interaction.reply({ content: 'This stock control is no longer available. Run `/stocks` again.', flags: MessageFlags.Ephemeral });
    }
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
    return interaction.showModal(modal);
  }

  async handleSelectMenu(interaction) {
    const [, action, ownerId, pageRaw] = interaction.customId.split(':');
    if (action !== 'position' || !interaction.guild || interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'This stock selector belongs to another operator or has expired. Run `/stocks` to open your own.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const ticker = interaction.values?.[0];
    const [stocks, { profile, perks }] = await Promise.all([
      this.#stockService.getAllStocks(),
      this.#profileService.getMemberPerks(interaction.guild.id, ownerId),
    ]);
    const metrics = calculatePortfolio(stocks, profile, perks.stockEdgePct);
    const position = metrics.positions.find((held) => held.ticker === ticker);
    if (!position) {
      return interaction.reply({ content: 'That ticker is no longer in your portfolio. Refresh the portfolio and try again.', flags: MessageFlags.Ephemeral });
    }

    const icon = position.pnl > 0 ? EMOJIS.stockUp : position.pnl < 0 ? EMOJIS.stockDown : EMOJIS.stockFlat;
    const detail = new BaseEmbed({
      title: `${icon} ${position.ticker} | ${position.name}`,
      description: `Owned shares: **${position.quantity}**\nAverage purchase price: ${formatCurrency(position.averageBuy)}\nCurrent price: ${formatCurrency(position.currentPrice)}\nMarket value: ${formatCurrency(position.marketValue)}\nUnrealized P&L: ${formatSignedCurrency(position.pnl)} (${formatPercentage(position.pnlPct)})\nEstimated sell payout: ${formatCurrency(position.estimatedSellPayout)}`,
      color: position.pnl > 0 ? 0x00e5a0 : position.pnl < 0 ? 0xff5a3c : 0x38bdf8,
      footer: `Sell Multiplier: ${(metrics.sellFactor * 100).toFixed(1)}%`,
    }).build();
    const rows = [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`stocks:portfolio:${ownerId}:${pageRaw || 0}`).setLabel('Back to Portfolio').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`stocks:buy:${ownerId}`).setLabel('Buy Shares').setEmoji(EMOJIS.stockUp).setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`stocks:sell:${ownerId}`).setLabel('Sell Shares').setEmoji(EMOJIS.stockDown).setStyle(ButtonStyle.Danger)
    )];
    return interaction.update({ ...detail, components: rows });
  }
  async handleModal(interaction) {
    const [, , tradeSide, ownerId] = interaction.customId.split(':');
    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'This trading modal does not belong to you.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (tradeSide === 'analysis') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const ticker = interaction.fields.getTextInputValue('company_ticker').trim();
      const analysis = await this.#stockService.getCompanyAnalysis(ticker);
      if (!analysis) {
        return interaction.editReply({ content: `No company financial profile was found for \`${ticker.toUpperCase()}\`.` });
      }
      return interaction.editReply(this.#buildCompanyAnalysis(analysis));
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
