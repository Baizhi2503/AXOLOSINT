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
import { EMOJIS, formatAX } from '../../../core/emojis.js';

export class StocksCommand {
  #stockService;
  #profileService;

  constructor(stockService, profileService) {
    this.#stockService = stockService;
    this.#profileService = profileService;
    this.cooldown = 4;

    this.data = new SlashCommandBuilder()
      .setName('stocks')
      .setDescription('View the 15 cybersecurity companies, live rates, and trade shares (1–99)');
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
        `**Wallet:** ${formatAX(profile.wallet)}  •  **Holdings Value:** ${formatAX(portfolioValue)}`,
        '',
        ...lines,
      ].join('\n'),
      color: 0x38bdf8,
      footer: 'Click Buy or Sell below to trade 1–99 shares • Updates hourly',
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
        .setStyle(ButtonStyle.Danger)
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
    const [, tradeSide, ownerId] = interaction.customId.split(':');
    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'Run `/stocks` yourself to open your own trading terminal!',
        flags: MessageFlags.Ephemeral,
      });
    }

    const isBuy = tradeSide === 'buy';
    const modal = new ModalBuilder()
      .setCustomId(`stocks:modal:${tradeSide}:${ownerId}`)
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