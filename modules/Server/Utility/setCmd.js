import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';
import { ensureModerator } from './modGuard.js';

const PRESET_LABELS = {
  admin: 'Admin (Administrators Only)',
  moderators: 'Moderators (Moderator Role Only)',
  public_no_speak: 'Public — Read Only (No Speak)',
  public_speak: 'Public — Open Chat (Speak)',
};

export class SetCommand {
  constructor() {
    this.cooldown = 5;

    this.data = new SlashCommandBuilder()
      .setName('set')
      .setDescription('Server setup and configuration utilities')
      .addSubcommand((sub) =>
        sub
          .setName('channel')
          .setDescription('Create a text channel with pre-configured permission presets')
          .addStringOption((opt) =>
            opt
              .setName('name')
              .setDescription('Name for the new channel (e.g. server-rules)')
              .setRequired(true)
              .setMaxLength(100)
          )
          .addStringOption((opt) =>
            opt
              .setName('preset')
              .setDescription('Permission preset to apply')
              .setRequired(true)
              .addChoices(
                { name: 'Admin (Private — Administrators only)', value: 'admin' },
                { name: 'Moderators (Private — MODERATOR_ROLE_ID only)', value: 'moderators' },
                { name: 'Public (No Speak — Read-only for @everyone)', value: 'public_no_speak' },
                { name: 'Public (Speak — View & chat for @everyone)', value: 'public_speak' }
              )
          )
          .addChannelOption((opt) =>
            opt
              .setName('category')
              .setDescription('Optional category to place the channel under')
              .addChannelTypes(ChannelType.GuildCategory)
              .setRequired(false)
          )
      );
  }

  #buildOverwrites(guild, preset, modRoleId) {
    const everyoneId = guild.roles.everyone.id;
    const botId = guild.members.me.id;

    // Keep AXO able to view and post in every channel it creates
    const botAllow = {
      id: botId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageChannels,
      ],
    };

    switch (preset) {
      case 'admin':
        // Discord grants Administrator roles implicit access to all channels regardless of overwrites
        return [
          {
            id: everyoneId,
            deny: [PermissionFlagsBits.ViewChannel],
          },
          botAllow,
        ];

      case 'moderators':
        return [
          {
            id: everyoneId,
            deny: [PermissionFlagsBits.ViewChannel],
          },
          {
            id: modRoleId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.AttachFiles,
              PermissionFlagsBits.EmbedLinks,
            ],
          },
          botAllow,
        ];

      case 'public_no_speak':
        return [
          {
            id: everyoneId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.ReadMessageHistory,
            ],
            deny: [
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.SendMessagesInThreads,
              PermissionFlagsBits.CreatePublicThreads,
              PermissionFlagsBits.CreatePrivateThreads,
              PermissionFlagsBits.AddReactions,
            ],
          },
          {
            id: modRoleId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ManageMessages,
            ],
          },
          botAllow,
        ];

      case 'public_speak':
      default:
        return [
          {
            id: everyoneId,
            allow: [
              PermissionFlagsBits.ViewChannel,
              PermissionFlagsBits.SendMessages,
              PermissionFlagsBits.ReadMessageHistory,
              PermissionFlagsBits.AttachFiles,
              PermissionFlagsBits.EmbedLinks,
            ],
          },
          botAllow,
        ];
    }
  }

  async execute(interaction) {
    if (!(await ensureModerator(interaction))) return;

    const subcommand = interaction.options.getSubcommand();
    if (subcommand !== 'channel') return;

    const rawName = interaction.options.getString('name', true);
    const preset = interaction.options.getString('preset', true);

    if (
      preset === 'admin' &&
      !interaction.member.permissions.has(PermissionFlagsBits.Administrator) &&
      !interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)
    ) {
      return interaction.reply({
        content: 'Creating an **Admin** channel requires the `Administrator` or `Manage Server` permission.',
        flags: MessageFlags.Ephemeral,
      });
    }
    const category = interaction.options.getChannel('category');
    const modRoleId = process.env.MODERATOR_ROLE_ID;

    const sanitizedName = rawName
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-_]/g, '')
      .slice(0, 100);

    if (!sanitizedName) {
      return interaction.reply({
        content: 'Invalid channel name. Use letters, numbers, hyphens, or underscores.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const overwrites = this.#buildOverwrites(interaction.guild, preset, modRoleId);

      const createdChannel = await interaction.guild.channels.create({
        name: sanitizedName,
        type: ChannelType.GuildText,
        parent: category?.id ?? null,
        permissionOverwrites: overwrites,
        reason: `Created via /set channel (${preset}) by ${interaction.user.tag}`,
      });

      const embed = new BaseEmbed({
        title: 'Channel Created',
        color: 0x00e5a0,
        footer: 'AXOLOSINT • Server Utility',
      })
        .addField('Channel', `${createdChannel} (\`#${createdChannel.name}\`)`, true)
        .addField('Preset', `\`${PRESET_LABELS[preset]}\``, true)
        .addField('Category', category ? `${category.name}` : '*None (Top Level)*', true)
        .build();

      await interaction.editReply(embed);
    } catch (err) {
      console.error('[Utility] Failed creating channel:', err);
      await interaction.editReply({
        content: `Failed to create channel: ${err.message}`,
      });
    }
  }
}