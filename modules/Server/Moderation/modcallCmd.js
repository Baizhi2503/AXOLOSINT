import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonBuilder,
  ButtonStyle,
  ContextMenuCommandBuilder,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';

const PENDING_TTL_MS = 10 * 60 * 1000;

export class ModcallCommand {
  #pendingReports = new Map();

  constructor() {
    this.cooldown = 15;
    this.data = new ContextMenuCommandBuilder()
      .setName('Modcall')
      .setType(ApplicationCommandType.Message);
  }

  #extractMediaUrl(message) {
    // 1. Direct image/gif file attachment
    const imageAttachment = message.attachments.find((att) => {
      if (att.contentType?.startsWith('image/')) return true;
      return /\.(png|jpe?g|gif|webp)(\?|$)/i.test(att.url);
    });
    if (imageAttachment) return imageAttachment.url;

    // 2. Embed image or thumbnail (e.g., Tenor / Giphy / unfurled links)
    for (const embed of message.embeds) {
      if (embed.image?.url) return embed.image.url;
      if (embed.thumbnail?.url) return embed.thumbnail.url;
    }

    // 3. Direct image/gif URL inside message text
    const urlMatch = message.content?.match(/https?:\/\/\S+\.(?:png|jpe?g|gif|webp)(?:\?\S*)?/i);
    if (urlMatch) return urlMatch[0];

    return null;
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Modcalls can only be submitted inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const targetMessage = interaction.targetMessage;
    const reportedUser = targetMessage.author;

    if (reportedUser.id === interaction.user.id) {
      return interaction.reply({
        content: 'You cannot submit a modcall against yourself.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (reportedUser.id === interaction.client.user.id) {
      return interaction.reply({
        content: 'You cannot submit a modcall against AXO.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const reportKey = crypto.randomBytes(6).toString('hex');
    const mediaUrl = this.#extractMediaUrl(targetMessage);

    this.#pendingReports.set(reportKey, {
      reporterId: interaction.user.id,
      reporterTag: interaction.user.tag,
      reportedId: reportedUser.id,
      reportedTag: reportedUser.tag,
      reportedAvatar: reportedUser.displayAvatarURL({ extension: 'png', size: 256 }),
      channelId: targetMessage.channelId,
      messageId: targetMessage.id,
      messageUrl: targetMessage.url,
      messageContent: targetMessage.content || '',
      mediaUrl,
    });

    setTimeout(() => this.#pendingReports.delete(reportKey), PENDING_TTL_MS);

    const modal = new ModalBuilder()
      .setCustomId(`Modcall:modal:${reportKey}`)
      .setTitle('Submit Modcall Report');

    const reasonInput = new TextInputBuilder()
      .setCustomId('report_reason')
      .setLabel('Why are you reporting this message/user?')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Describe the rule violation or issue for the moderators...')
      .setMinLength(3)
      .setMaxLength(500)
      .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
    await interaction.showModal(modal);
  }

  async handleModal(interaction) {
    const [, , reportKey] = interaction.customId.split(':');
    const report = this.#pendingReports.get(reportKey);

    if (!report) {
      return interaction.reply({
        content: '⏳ This modcall session expired. Please right-click the message and submit again.',
        flags: MessageFlags.Ephemeral,
      });
    }

    this.#pendingReports.delete(reportKey);

    const modcallChannelId = process.env.MODCALL_CHANNEL_ID;
    if (!modcallChannelId) {
      return interaction.reply({
        content: 'Configuration error: `MODCALL_CHANNEL_ID` is not set in `.env`.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const modcallChannel =
      interaction.guild.channels.cache.get(modcallChannelId) ||
      (await interaction.guild.channels.fetch(modcallChannelId).catch(() => null));

    if (!modcallChannel || !modcallChannel.isTextBased()) {
      return interaction.reply({
        content: 'Configuration error: Could not access `MODCALL_CHANNEL_ID`.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const reason = interaction.fields.getTextInputValue('report_reason').trim();
    const modRoleId = process.env.MODERATOR_ROLE_ID;

    const snippet = report.messageContent
      ? report.messageContent.length > 1000
        ? `${report.messageContent.slice(0, 997)}...`
        : report.messageContent
      : report.mediaUrl
        ? '*[Image / GIF Attachment]*'
        : '*[No text content]*';

    const embed = new EmbedBuilder()
      .setTitle('🚨 Incoming Modcall Report')
      .setColor(0xff4f9e)
      .setThumbnail(report.reportedAvatar)
      .addFields(
        {
          name: 'Reported User',
          value: `<@${report.reportedId}> (${report.reportedTag})\n\`${report.reportedId}\``,
          inline: true,
        },
        {
          name: 'Reported By',
          value: `<@${report.reporterId}> (${report.reporterTag})\n\`${report.reporterId}\``,
          inline: true,
        },
        {
          name: 'Channel',
          value: `<#${report.channelId}> • [Jump to Message](${report.messageUrl})`,
          inline: false,
        },
        {
          name: 'Reason',
          value: reason,
          inline: false,
        },
        {
          name: 'Reported Message',
          value: snippet,
          inline: false,
        }
      )
      .setFooter({ text: 'AXOLOSINT • Modcall Dispatch' })
      .setTimestamp();

    if (report.mediaUrl) {
      embed.setImage(report.mediaUrl);
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`Modcall:addressed:${report.reporterId}`)
        .setLabel('Addressed')
        .setEmoji('✅')
        .setStyle(ButtonStyle.Success)
    );

    const pingContent = modRoleId ? `<@&${modRoleId}>` : '🚨 **New Modcall**';

    await modcallChannel.send({
      content: pingContent,
      embeds: [embed],
      components: [row],
      allowedMentions: modRoleId ? { roles: [modRoleId] } : undefined,
    });

    await interaction.editReply({
      content: '✅ Your modcall has been sent to the moderation team. Thank you for helping keep AXOLOSINT safe!',
    });
  }

  async handleButton(interaction) {
    const [, action, reporterId] = interaction.customId.split(':');
    if (action !== 'addressed') return;

    const modRoleId = process.env.MODERATOR_ROLE_ID?.trim();
    const adminRoleId = process.env.ADMIN_ROLE_ID?.trim();
    const hasMod = modRoleId && interaction.member.roles.cache.has(modRoleId);
    const hasAdmin = adminRoleId && interaction.member.roles.cache.has(adminRoleId);
    if ((modRoleId || adminRoleId) && !hasMod && !hasAdmin) {
      return interaction.reply({
        content: 'Only moderators can mark a modcall as addressed.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferUpdate();

    let dmDelivered = true;
    const reporter = await interaction.client.users.fetch(reporterId).catch(() => null);
    if (reporter) {
      await reporter
        .send(
          'Your modcall has been acknowledged, thank you for being a supportive member <:StrawberryAxolotl:1565708496584835253>'
        )
        .catch(() => {
          dmDelivered = false;
        });
    } else {
      dmDelivered = false;
    }

    const existingEmbed = interaction.message.embeds[0];
    const updatedEmbed = existingEmbed
      ? EmbedBuilder.from(existingEmbed)
          .setColor(0x00e5a0)
          .addFields({
            name: 'Status',
            value: `✅ Addressed by <@${interaction.user.id}>${dmDelivered ? '' : ' *(Reporter DMs closed)*'}`,
            inline: false,
          })
      : null;

    const disabledRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`Modcall:addressed:${reporterId}`)
        .setLabel(`Addressed by ${interaction.user.username}`)
        .setEmoji('✅')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true)
    );

    await interaction.editReply({
      embeds: updatedEmbed ? [updatedEmbed] : [],
      components: [disabledRow],
    });
  }
}