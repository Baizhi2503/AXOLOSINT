import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';
import { ensureModerator } from './modGuard.js';

const MODAL_TTL_MS = 10 * 60 * 1000;

export class AnnouncementCommand {
  #pendingModals = new Map();

  constructor() {
    this.cooldown = 5;

    this.data = new SlashCommandBuilder()
      .setName('announcement')
      .setDescription('Post an official server announcement through AXO')
      .addStringOption((opt) =>
        opt
          .setName('message')
          .setDescription('Announcement body (type "modal" to open a multi-paragraph editor)')
          .setRequired(true)
          .setMaxLength(3500)
      )
      .addBooleanOption((opt) =>
        opt
          .setName('is_poll')
          .setDescription('Add 👍 / 👎 reaction voting to this announcement')
          .setRequired(true)
      )
      .addBooleanOption((opt) =>
        opt
          .setName('is_embed')
          .setDescription('Wrap the announcement inside a styled AXOLOSINT embed')
          .setRequired(true)
      )
      .addChannelOption((opt) =>
        opt
          .setName('channel')
          .setDescription('Target channel (defaults to current channel)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName('title')
          .setDescription('Optional embed title (used when is_embed is true)')
          .setMaxLength(200)
          .setRequired(false)
      )
      .addAttachmentOption((opt) =>
        opt
          .setName('file')
          .setDescription('Optional image, GIF, or file attachment to include')
          .setRequired(false)
      )
      .addBooleanOption((opt) =>
        opt
          .setName('ping_everyone')
          .setDescription('Mention @everyone with this announcement (default: false)')
          .setRequired(false)
      );
  }

  #isImageAttachment(attachment) {
    if (!attachment) return false;
    if (attachment.contentType?.startsWith('image/')) return true;
    return /\.(png|jpe?g|gif|webp)(\?|$)/i.test(attachment.name || attachment.url || '');
  }

  async #postAnnouncement(interaction, {
    formattedMessage,
    isPoll,
    isEmbed,
    targetChannel,
    customTitle,
    attachment,
    pingEveryone,
  }) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const payload = {};

      if (pingEveryone) {
        payload.content = '@everyone';
        payload.allowedMentions = { parse: ['everyone'] };
      }

      if (attachment) {
        const builtFile = new AttachmentBuilder(attachment.url, { name: attachment.name });
        payload.files = [builtFile];
      }

      if (isEmbed) {
        const embedBuilt = new BaseEmbed({
          title: customTitle || '📢 AXOLOSINT Announcement',
          description: formattedMessage,
          color: 0xff4f9e,
          footer: `Announced by ${interaction.user.displayName} • AXOLOSINT`,
        }).build();

        if (attachment && this.#isImageAttachment(attachment)) {
          embedBuilt.embeds[0].setImage(`attachment://${attachment.name}`);
        }

        payload.embeds = embedBuilt.embeds;
      } else {
        payload.content = pingEveryone
          ? `@everyone\n\n${formattedMessage}`
          : formattedMessage;
      }

      const sentMsg = await targetChannel.send(payload);

      let reactionNote = '';
      if (isPoll) {
        try {
          await sentMsg.react('👍');
          await sentMsg.react('👎');
        } catch {
          reactionNote = ' *(Note: could not add poll reactions — check `AddReactions` permission)*';
        }
      }

      await interaction.editReply({
        content: `✅ Announcement posted in ${targetChannel} — [Jump to Message](${sentMsg.url})${reactionNote}`,
      });
    } catch (err) {
      console.error('[Utility] Failed posting announcement:', err);
      await interaction.editReply({
        content: `Failed to post announcement: ${err.message}`,
      });
    }
  }

  async execute(interaction) {
    if (!(await ensureModerator(interaction))) return;

    const rawMessage = interaction.options.getString('message', true);
    const uploadedFile = interaction.options.getAttachment('file');

    const config = {
      isPoll: interaction.options.getBoolean('is_poll', true),
      isEmbed: interaction.options.getBoolean('is_embed', true),
      targetChannel: interaction.options.getChannel('channel') || interaction.channel,
      customTitle: interaction.options.getString('title'),
      attachment: uploadedFile
        ? {
            url: uploadedFile.url,
            name: uploadedFile.name,
            contentType: uploadedFile.contentType,
          }
        : null,
      pingEveryone: interaction.options.getBoolean('ping_everyone') ?? false,
    };

    if (rawMessage.trim().toLowerCase() === 'modal') {
      const stateKey = crypto.randomBytes(6).toString('hex');
      this.#pendingModals.set(stateKey, {
        authorId: interaction.user.id,
        ...config,
      });
      setTimeout(() => this.#pendingModals.delete(stateKey), MODAL_TTL_MS);

      const modal = new ModalBuilder()
        .setCustomId(`announcement:${stateKey}`)
        .setTitle('Compose Announcement');

      const bodyInput = new TextInputBuilder()
        .setCustomId('announcement_body')
        .setLabel('Announcement Message (Paragraphs Supported)')
        .setStyle(TextInputStyle.Paragraph)
        .setPlaceholder('Write your announcement across multiple paragraphs here...')
        .setMinLength(1)
        .setMaxLength(3500)
        .setRequired(true);

      modal.addComponents(new ActionRowBuilder().addComponents(bodyInput));
      await interaction.showModal(modal);
      return;
    }

    await this.#postAnnouncement(interaction, {
      ...config,
      formattedMessage: rawMessage.replace(/\\n/g, '\n'),
    });
  }

  async handleModal(interaction) {
    const [, stateKey] = interaction.customId.split(':');
    const pending = this.#pendingModals.get(stateKey);

    if (!pending) {
      return interaction.reply({
        content: '⏳ This announcement modal expired. Please run `/announcement` again.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (pending.authorId !== interaction.user.id) {
      return interaction.reply({
        content: '❌ This modal does not belong to you.',
        flags: MessageFlags.Ephemeral,
      });
    }

    this.#pendingModals.delete(stateKey);

    const modalBody = interaction.fields.getTextInputValue('announcement_body').trim();
    if (!modalBody) {
      return interaction.reply({
        content: 'Announcement message cannot be empty.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await this.#postAnnouncement(interaction, {
      ...pending,
      formattedMessage: modalBody,
    });
  }
}