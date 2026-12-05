import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';
import { EMOJIS, formatAX, formatAXPlain } from '../../../core/emojis.js';
import { round1 } from '../Profile/profileService.js';

export class WalletCommand {
  #profileService;
  #stockService;

  constructor(profileService, stockService) {
    this.#profileService = profileService;
    this.#stockService = stockService;
    this.cooldown = 4;

    this.data = new SlashCommandBuilder()
      .setName('wallet')
      .setDescription('Check your AX$ wallet balance or share AX$ with another operator')
      .addSubcommand((sub) =>
        sub
          .setName('balance')
          .setDescription('Check your liquid AX$, Net Worth, and stock portfolio value')
          .addUserOption((opt) =>
            opt.setName('user').setDescription('Operator wallet to inspect (defaults to you)')
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName('share')
          .setDescription('Gift AX$ from your wallet to another operator (boosts Kindness!)')
          .addUserOption((opt) =>
            opt.setName('to').setDescription('Recipient operator').setRequired(true)
          )
          .addNumberOption((opt) =>
            opt
              .setName('amount')
              .setDescription('Amount of AX$ to send (minimum AX$10)')
              .setMinValue(10)
              .setMaxValue(100000)
              .setRequired(true)
          )
      );
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Wallets can only be accessed inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (sub === 'balance') {
      await interaction.deferReply();
      const target = interaction.options.getUser('user') || interaction.user;
      const [profile, stocks] = await Promise.all([
        this.#profileService.getOrCreateProfile(guildId, target.id),
        this.#stockService.getAllStocks(),
      ]);

      const priceMap = new Map(stocks.map((s) => [s.ticker, s.price]));
      let stockValue = 0;
      for (const [ticker, qty] of Object.entries(profile.portfolio || {})) {
        stockValue += Number(qty || 0) * (priceMap.get(ticker) || 0);
      }

      const embed = new BaseEmbed({
        title: `💳 Operator Wallet • ${target.username}`,
        description: [
          `${EMOJIS.currency} **Liquid Wallet:** ${formatAX(profile.wallet)}`,
          `${EMOJIS.stockUp} **Stock Holdings:** ${formatAX(round1(stockValue))}`,
          `${EMOJIS.netWorth} **Lifetime Net Worth:** ${formatAX(profile.netWorth)}`,
        ].join('\n'),
        color: 0xffd166,
        footer: 'Use /wallet share to gift AX$ and raise your Kindness stat',
      }).build();

      await interaction.editReply(embed);
      return;
    }

    if (sub === 'share') {
      const recipient = interaction.options.getUser('to', true);
      const amount = round1(interaction.options.getNumber('amount', true));

      if (recipient.bot) {
        return interaction.reply({
          content: 'You cannot share AX$ with a bot.',
          flags: MessageFlags.Ephemeral,
        });
      }

      if (recipient.id === interaction.user.id) {
        return interaction.reply({
          content: 'You cannot transfer AX$ to yourself.',
          flags: MessageFlags.Ephemeral,
        });
      }

      await interaction.deferReply();

      const spent = await this.#profileService.spendCurrency(guildId, interaction.user.id, amount);
      if (!spent.ok) {
        return interaction.editReply({
          content: `❌ ${spent.reason} (Your wallet: **${formatAXPlain(spent.profile?.wallet ?? 0)}**)`,
        });
      }

      await this.#profileService.addCurrency(guildId, recipient.id, amount, false);

      // Kindness boost scales with generosity: +0.5 up to +3.0
      const kindnessGain = round1(Math.min(3.0, Math.max(0.5, amount / 100)));
      await this.#profileService.adjustStats(
        guildId,
        interaction.user.id,
        { kindness: kindnessGain },
        `Shared ${formatAXPlain(amount)} with ${recipient.username}`
      );

      const embed = new BaseEmbed({
        title: `${EMOJIS.currency} AX$ Transfer Completed!`,
        description: [
          `<@${interaction.user.id}> gifted **${formatAXPlain(amount)}** to <@${recipient.id}>!`,
          `💖 **Generosity Bonus:** \`+${kindnessGain.toFixed(1)} KINDNESS\` awarded to <@${interaction.user.id}>.`,
        ].join('\n\n'),
        color: 0x00e5a0,
        footer: `Sender Remaining Wallet: ${formatAXPlain(spent.profile.wallet)}`,
      }).build();

      await interaction.editReply({
        ...embed,
        allowedMentions: { users: [interaction.user.id, recipient.id] },
      });
    }
  }
}