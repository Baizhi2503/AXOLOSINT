import {
  SlashCommandBuilder,
  AttachmentBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
} from 'discord.js';
import { Gta6CardRenderer, ICON_CHOICES } from './cardRenderer.js';

export class MissionCommand {
  #pendingModals = new Map();

  constructor() {
    this.cooldown = 5;
    this.data = new SlashCommandBuilder()
      .setName('mission')
      .setDescription('Generate a GTA 6 style mission notification card')
      .addStringOption((opt) =>
        opt.setName('title').setDescription('Mission header').setRequired(true).setMaxLength(60)
      )
      .addStringOption((opt) =>
        opt.setName('objective').setDescription('Main objective text').setRequired(true).setMaxLength(160)
      )
      .addStringOption((opt) =>
        opt.setName('bonus').setDescription('Optional bonus line').setMaxLength(90)
      )
      .addStringOption((opt) =>
        opt
          .setName('icon')
          .setDescription('Bonus line icon')
          .addChoices(...ICON_CHOICES)
      )
      .addStringOption((opt) =>
        opt
          .setName('accent')
          .setDescription('Card accent color')
          .addChoices(
            { name: 'Vice Pink', value: 'pink' },
            { name: 'Ocean Cyan', value: 'cyan' },
            { name: 'Sunset Amber', value: 'amber' },
            { name: 'Mint Green', value: 'green' },
            { name: 'Crimson Red', value: 'red' },
            { name: '🎨 Custom Hex Code...', value: 'custom' }
          )
      )
      .addUserOption((opt) =>
        opt.setName('target').setDescription('User avatar to display (defaults to you)')
      )
      .addAttachmentOption((opt) =>
        opt.setName('image').setDescription('Upload a custom portrait photo instead of using a user avatar')
      )
      .addBooleanOption((opt) =>
        opt.setName('tv_effect').setDescription('Apply TV screen tilt & glare shader (default: true)')
      )
      .addBooleanOption((opt) =>
        opt.setName('as_gif').setDescription('Convert output to an animated .gif so you can favorite it in Discord')
      );
  }

  #extractPayload(interaction) {
    const customImage = interaction.options.getAttachment('image');
    const targetUser = interaction.options.getUser('target') || interaction.user;

    const isValidImage = customImage && customImage.contentType?.startsWith('image/');
    const avatarUrl = isValidImage
      ? customImage.url
      : targetUser.displayAvatarURL({ extension: 'png', size: 512 });

    return {
      title: interaction.options.getString('title'),
      objective: interaction.options.getString('objective'),
      bonusLine: interaction.options.getString('bonus') || '',
      icon: interaction.options.getString('icon') || 'heart',
      accent: interaction.options.getString('accent') || 'pink',
      avatarUrl,
      tvEffect: interaction.options.getBoolean('tv_effect') ?? true,
      asGif: interaction.options.getBoolean('as_gif') ?? false,
    };
  }

  async execute(interaction) {
    const payload = this.#extractPayload(interaction);

    if (payload.accent === 'custom') {
      const stateKey = interaction.id;
      this.#pendingModals.set(stateKey, payload);
      setTimeout(() => this.#pendingModals.delete(stateKey), 5 * 60 * 1000);

      const modal = new ModalBuilder()
        .setCustomId(`mission:${stateKey}`)
        .setTitle('Custom Card Accent Color');

      const hexInput = new TextInputBuilder()
        .setCustomId('hex_code')
        .setLabel('Enter Hex Color Code (e.g. #8a2be2 or 00ff99)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('#ff4f9e')
        .setMinLength(3)
        .setMaxLength(7)
        .setRequired(true);

      modal.addComponents(new ActionRowBuilder().addComponents(hexInput));
      await interaction.showModal(modal);
      return;
    }

    await interaction.deferReply();
    const attachment = await this.#buildAttachment(payload);
    await interaction.editReply({ files: [attachment] });
  }

  async handleModal(interaction) {
    const [, stateKey] = interaction.customId.split(':');
    const payload = this.#pendingModals.get(stateKey);

    if (!payload) {
      await interaction.reply({
        content: 'This modal session expired. Please run `/mission` again.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    this.#pendingModals.delete(stateKey);
    const rawHex = interaction.fields.getTextInputValue('hex_code');
    const validHex = Gta6CardRenderer.normalizeHex(rawHex, null);

    if (!validHex) {
      await interaction.reply({
        content: `\`${rawHex}\` is not a valid hex color code. Try formats like \`#8a2be2\` or \`00ffaa\`.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.deferReply();
    const attachment = await this.#buildAttachment({ ...payload, accent: validHex });
    await interaction.editReply({ files: [attachment] });
  }

  async #buildAttachment(payload) {
    const renderer = new Gta6CardRenderer();
    const buffer = await renderer.render(payload);
    const ext = payload.asGif ? 'gif' : 'png';
    return new AttachmentBuilder(buffer, { name: `gta6-mission.${ext}` });
  }
}