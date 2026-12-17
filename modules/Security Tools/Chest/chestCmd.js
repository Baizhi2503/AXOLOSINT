import {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';

export class ChestCommand {
  #chestService;

  constructor(chestService) {
    this.#chestService = chestService;
    this.cooldown = 5;

    this.data = new SlashCommandBuilder()
      .setName('chest')
      .setDescription('Submit a chest flag or trigger a chest spawn (mods)')
      .addSubcommand((sub) =>
        sub
          .setName('submit')
          .setDescription('Submit a decoded AXO-{...} flag for an active chest in this channel')
          .addStringOption((opt) =>
            opt
              .setName('flag')
              .setDescription('Decoded flag in AXO-{...} format')
              .setRequired(true)
              .setMaxLength(80)
          )
      );
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Chests can only be opened or claimed inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const sub = interaction.options.getSubcommand();

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const active = await this.#chestService.getChest(
      (
        await interaction.channel.messages.fetch({ limit: 15 }).catch(() => null)
      )?.find((m) => m.author?.id === interaction.client.user.id && m.components?.length)?.components?.[0]?.components?.[0]?.customId?.split(':')[2]
    );

    if (!active || active.channelId !== interaction.channelId || active.claimed) {
      return interaction.editReply({
        content: '❌ There is no active unclaimed chest in this channel right now.',
      });
    }

    const flagInput = interaction.options.getString('flag', true).trim();
    const res = await this.#chestService.claimChest(
      active.chestId,
      interaction.user,
      flagInput,
      interaction.channel
    );

    if (!res.ok) {
      return interaction.editReply({ content: `❌ ${res.reason}` });
    }

    return interaction.editReply({
      content: `🎉 **Flag Accepted!** You earned **AX$${res.ax}**, **+${res.xp} XP**, and **+${res.intellect.toFixed(1)} INTELLECT**${res.leveledUp ? ` — and **leveled up to Lv.${res.level}**!` : '!'}`,
    });
  }

  async handleButton(interaction) {
    const [, action, chestId] = interaction.customId.split(':');
    const record = await this.#chestService.getChest(chestId);

    if (!record || record.claimed || new Date(record.expiresAt).getTime() <= Date.now()) {
      return interaction.reply({
        content: '⏳ This chest has already been claimed or expired.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (action === 'copy') {
      const raw = String(record.payload || '').slice(0, 2000);
      return interaction.reply({
        content: raw || '*(Empty payload)*',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (action === 'hint') {
      return interaction.reply({
        content: `💡 **Hint (${record.cipherName}):** ${record.hint}`,
        flags: MessageFlags.Ephemeral,
      });
    }

    if (action === 'unlock') {
      const modal = new ModalBuilder()
        .setCustomId(`chest:modal:${chestId}`)
        .setTitle(`Unlock Chest #${chestId}`);

      const input = new TextInputBuilder()
        .setCustomId('flag_answer')
        .setLabel('Enter Decoded Flag (AXO-{...})')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('AXO-{WORD_WORD}')
        .setMinLength(5)
        .setMaxLength(80)
        .setRequired(true);

      modal.addComponents(new ActionRowBuilder().addComponents(input));
      return interaction.showModal(modal);
    }
  }

  async handleModal(interaction) {
    const [, , chestId] = interaction.customId.split(':');
    const submitted = interaction.fields.getTextInputValue('flag_answer').trim();

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await this.#chestService.claimChest(
      chestId,
      interaction.user,
      submitted,
      interaction.channel
    );

    if (!res.ok) {
      return interaction.editReply({ content: `❌ ${res.reason}` });
    }

    return interaction.editReply({
      content: `🎉 **Chest Unlocked!** You earned **AX$${res.ax}**, **+${res.xp} XP**, and **+${res.intellect.toFixed(1)} INTELLECT**${res.leveledUp ? ` — and **leveled up to Lv.${res.level}**!` : '!'}`,
    });
  }
}