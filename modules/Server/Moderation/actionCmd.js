import { ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';
import { parseDuration } from './durationParser.js';

const ACTION_META = {
  warn: { label: 'Warning Issued', color: 0xffb21f },
  mute: { label: 'Member Muted', color: 0xff9f1c },
  unmute: { label: 'Member Unmuted', color: 0x00e5a0 },
  kick: { label: 'Member Kicked', color: 0xff5a3c },
  ban: { label: 'Member Banned', color: 0xe74c3c },
  unban: { label: 'User Unbanned', color: 0x33c6ff },
};

const BLINDABLE_CHANNEL_TYPES = new Set([
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildForum,
]);

export class ActionCommand {
  #db;
  #muteTimers = new Map();
  #blindTimers = new Map();

  constructor(db) {
    this.#db = db;
    this.cooldown = 3;

    this.data = new SlashCommandBuilder()
      .setName('action')
      .setDescription('Execute a moderation action (warn, mute, unmute, kick, ban, unban)')
      .addStringOption((opt) =>
        opt
          .setName('user')
          .setDescription('Target member @mention or raw Discord User ID')
          .setRequired(true)
          .setMaxLength(32)
      )
      .addStringOption((opt) =>
        opt
          .setName('action')
          .setDescription('Moderation action to perform')
          .setRequired(true)
          .addChoices(
            { name: 'Warn', value: 'warn' },
            { name: 'Mute', value: 'mute' },
            { name: 'Unmute', value: 'unmute' },
            { name: 'Kick', value: 'kick' },
            { name: 'Ban', value: 'ban' },
            { name: 'Unban', value: 'unban' }
          )
      )
      .addStringOption((opt) =>
        opt
          .setName('reason')
          .setDescription('Reason for this moderation action')
          .setRequired(true)
          .setMaxLength(400)
      )
      .addStringOption((opt) =>
        opt
          .setName('duration')
          .setDescription('Duration for mute/ban (e.g. 30m, 6h, 7d) — defaults to permanent')
          .setRequired(false)
          .setMaxLength(20)
      );
  }

  async restoreScheduledMutes(client) {
    const activeMutes = await this.#db.collection('mod_mutes').find({}).toArray();
    for (const record of activeMutes) {
      this.#scheduleUnmute(client, record);
    }
  }

  async restoreScheduledBlinds(client) {
    const activeBlinds = await this.#db.collection('mod_blinds').find({}).toArray();
    for (const record of activeBlinds) {
      this.#scheduleUnblind(client, record);
    }
  }

  async applySystemMute(client, guildId, userId, durationMs, reason) {
    const muteRoleId = process.env.MUTE_ROLE_ID;
    if (!muteRoleId) return false;

    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return false;

    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member || member.id === guild.ownerId) return false;

    const botMember = guild.members.me;
    const muteRole =
      guild.roles.cache.get(muteRoleId) ||
      (await guild.roles.fetch(muteRoleId).catch(() => null));

    if (!muteRole || muteRole.position >= botMember.roles.highest.position) return false;
    if (member.roles.highest.position >= botMember.roles.highest.position) return false;

    await member.roles.add(muteRoleId, `[AXO Auto-Mod] ${reason}`);

    const expiresAt = new Date(Date.now() + durationMs);
    const record = { guildId: guild.id, userId, expiresAt };
    await this.#db.collection('mod_mutes').updateOne(
      { guildId: guild.id, userId },
      { $set: record },
      { upsert: true }
    );
    this.#scheduleUnmute(client, record);

    const minutes = Math.round(durationMs / 60_000);
    const durationLabel = minutes === 60 ? '1 hour' : `${minutes} minutes`;
    await this.#notifyUser(member.user, guild.name, 'mute', reason, durationLabel);

    const logEmbed = new BaseEmbed({
      title: 'Member Muted (Auto-Mod)',
      color: ACTION_META.mute.color,
      footer: 'AXOLOSINT • Automated Moderation System',
    })
      .addField('Target', `${member.user.tag} (\`${member.user.id}\`)`, true)
      .addField('Moderator', `${client.user.tag} (System)`, true)
      .addField('Duration', `\`${durationLabel}\``, true)
      .addField('Reason', reason, false)
      .build();

    await this.#sendModLog(guild, logEmbed);
    return true;
  }

  async #enforceBlindChannelOverwrites(guild, blindRoleId) {
    const botMember = guild.members.me;
    if (!botMember) return;

    const channels = guild.channels.cache.size
      ? guild.channels.cache
      : await guild.channels.fetch().catch(() => null);
    if (!channels) return;

    for (const channel of channels.values()) {
      if (!channel || !BLINDABLE_CHANNEL_TYPES.has(channel.type)) continue;

      const perms = channel.permissionsFor(botMember);
      if (!perms?.has(PermissionFlagsBits.ManageRoles)) continue;

      const existing = channel.permissionOverwrites.cache.get(blindRoleId);
      if (existing?.deny.has(PermissionFlagsBits.ReadMessageHistory)) continue;

      await channel.permissionOverwrites
        .edit(
          blindRoleId,
          { ReadMessageHistory: false },
          { reason: '[AXO Black Market] Enforce Neural Flashbang ReadMessageHistory deny' }
        )
        .catch(() => {});
    }
  }

  async applySystemBlind(client, guildId, userId, durationMs, reason) {
    const blindRoleId = process.env.BLIND_ROLE_ID?.trim();
    if (!blindRoleId) return false;

    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return false;

    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member || member.id === guild.ownerId) return false;

    const botMember = guild.members.me;
    const blindRole =
      guild.roles.cache.get(blindRoleId) ||
      (await guild.roles.fetch(blindRoleId).catch(() => null));

    if (!blindRole || blindRole.position >= botMember.roles.highest.position) return false;
    if (member.roles.highest.position >= botMember.roles.highest.position) return false;

    await this.#enforceBlindChannelOverwrites(guild, blindRoleId);
    await member.roles.add(blindRoleId, `[AXO Black Market] ${reason}`);

    const expiresAt = new Date(Date.now() + durationMs);
    const record = { guildId: guild.id, userId, expiresAt };
    await this.#db.collection('mod_blinds').updateOne(
      { guildId: guild.id, userId },
      { $set: record },
      { upsert: true }
    );
    this.#scheduleUnblind(client, record);
    return true;
  }

  #scheduleUnblind(client, record) {
    const key = `${record.guildId}:${record.userId}`;
    if (this.#blindTimers.has(key)) {
      clearTimeout(this.#blindTimers.get(key));
    }

    const MAX_TIMEOUT_MS = 2_147_483_647;
    const delay = Math.max(0, new Date(record.expiresAt).getTime() - Date.now());
    const timer = setTimeout(async () => {
      if (new Date(record.expiresAt).getTime() > Date.now() + 1000) {
        this.#scheduleUnblind(client, record);
        return;
      }
      this.#blindTimers.delete(key);
      await this.#db.collection('mod_blinds').deleteOne({ guildId: record.guildId, userId: record.userId });

      const blindRoleId = process.env.BLIND_ROLE_ID?.trim();
      if (!blindRoleId) return;

      const guild = await client.guilds.fetch(record.guildId).catch(() => null);
      if (!guild) return;

      const member = await guild.members.fetch(record.userId).catch(() => null);
      if (!member || !member.roles.cache.has(blindRoleId)) return;

      await member.roles.remove(blindRoleId, 'Temporary flashbang blindness expired').catch(() => {});
    }, Math.min(delay, MAX_TIMEOUT_MS));

    this.#blindTimers.set(key, timer);
  }

  async #resolveModLogChannel(guild) {
    const modLogId = process.env.MOD_LOG_CHANNEL_ID;
    if (!modLogId) return null;

    const channel =
      guild.channels.cache.get(modLogId) ||
      (await guild.channels.fetch(modLogId).catch(() => null));

    return channel?.isTextBased() ? channel : null;
  }

  async #sendModLog(guild, embedPayload) {
    const logChannel = await this.#resolveModLogChannel(guild);
    if (!logChannel) return false;

    await logChannel.send(embedPayload).catch((err) => {
      console.error('[Moderation] Failed to send mod log embed:', err);
    });
    return true;
  }

  #scheduleUnmute(client, record) {
    const key = `${record.guildId}:${record.userId}`;
    if (this.#muteTimers.has(key)) {
      clearTimeout(this.#muteTimers.get(key));
    }

    const MAX_TIMEOUT_MS = 2_147_483_647;
    const delay = Math.max(0, new Date(record.expiresAt).getTime() - Date.now());
    const timer = setTimeout(async () => {
      if (new Date(record.expiresAt).getTime() > Date.now() + 1000) {
        this.#scheduleUnmute(client, record);
        return;
      }
      this.#muteTimers.delete(key);
      await this.#db.collection('mod_mutes').deleteOne({ guildId: record.guildId, userId: record.userId });

      const muteRoleId = process.env.MUTE_ROLE_ID;
      if (!muteRoleId) return;

      const guild = await client.guilds.fetch(record.guildId).catch(() => null);
      if (!guild) return;

      const member = await guild.members.fetch(record.userId).catch(() => null);
      if (!member || !member.roles.cache.has(muteRoleId)) return;

      const removed = await member.roles
        .remove(muteRoleId, 'Temporary mute expired')
        .then(() => true)
        .catch(() => false);

      if (!removed) return;

      const expiryEmbed = new BaseEmbed({
        title: 'Member Unmuted (Auto)',
        color: ACTION_META.unmute.color,
        footer: 'AXOLOSINT • Moderation System',
      })
        .addField('Target', `${member.user.tag} (\`${member.user.id}\`)`, true)
        .addField('Moderator', `${client.user.tag} (System)`, true)
        .addField('Duration', '`N/A`', true)
        .addField('Reason', 'Temporary mute expired automatically', false)
        .build();

      await this.#sendModLog(guild, expiryEmbed);
    }, Math.min(delay, MAX_TIMEOUT_MS));

    this.#muteTimers.set(key, timer);
  }

  #extractUserId(rawInput) {
    const match = rawInput.trim().match(/^(?:<@!?)?(\d{17,20})>?$/);
    return match ? match[1] : null;
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'This command can only be used inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const modRoleId = process.env.MODERATOR_ROLE_ID?.trim();
    const adminRoleId = process.env.ADMIN_ROLE_ID?.trim();
    const miniModRoleId = process.env.MINI_MOD_ROLE_ID?.trim();
    if (!modRoleId && !adminRoleId && !miniModRoleId) {
      return interaction.reply({
        content: 'Configuration error: `MODERATOR_ROLE_ID` / `ADMIN_ROLE_ID` / `MINI_MOD_ROLE_ID` is not set in `.env`.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const hasMod = modRoleId && interaction.member.roles.cache.has(modRoleId);
    const hasAdmin = adminRoleId && interaction.member.roles.cache.has(adminRoleId);
    const hasMiniMod = miniModRoleId && interaction.member.roles.cache.has(miniModRoleId);
    if (!hasMod && !hasAdmin && !hasMiniMod) {
      return interaction.reply({
        content: 'You do not have permission to use `/action`.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!process.env.MOD_LOG_CHANNEL_ID) {
      return interaction.reply({
        content: 'Configuration error: `MOD_LOG_CHANNEL_ID` is not set in `.env`.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const logChannel = await this.#resolveModLogChannel(interaction.guild);
    if (!logChannel) {
      return interaction.reply({
        content: 'Configuration error: Could not access `MOD_LOG_CHANNEL_ID`. Check the channel ID and AXO\'s permissions.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const rawUser = interaction.options.getString('user', true);
    const action = interaction.options.getString('action', true);

    if (hasMiniMod && !hasMod && !hasAdmin && action !== 'warn' && action !== 'mute') {
      return interaction.reply({
        content: '❌ Mini-Mods can only use `warn` and `mute` actions.',
        flags: MessageFlags.Ephemeral,
      });
    }
    const reason = interaction.options.getString('reason', true);
    const rawDuration = interaction.options.getString('duration');

    const targetId = this.#extractUserId(rawUser);
    if (!targetId) {
      return interaction.reply({
        content: 'Invalid `user` input. Provide a valid `@mention` or 17–20 digit Discord User ID.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (targetId === interaction.user.id) {
      return interaction.reply({
        content: 'You cannot run moderation actions on yourself.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (targetId === interaction.client.user.id) {
      return interaction.reply({
        content: 'You cannot run moderation actions on AXO.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const duration = parseDuration(rawDuration);
    if (!duration.valid) {
      return interaction.reply({
        content: 'Invalid `duration` format. Use values like `15m`, `2h`, `7d`, `1w`, or leave blank for permanent.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();

    const { guild } = interaction;
    const targetUser = await interaction.client.users.fetch(targetId).catch(() => null);
    if (!targetUser) {
      return interaction.editReply({ content: `No Discord user found with ID \`${targetId}\`.` });
    }

    const targetMember = await guild.members.fetch(targetId).catch(() => null);
    const botMember = guild.members.me;

    if (targetMember) {
      if (targetMember.id === guild.ownerId) {
        return interaction.editReply({ content: 'Cannot moderate the server owner.' });
      }
      if (targetMember.roles.highest.position >= interaction.member.roles.highest.position && interaction.user.id !== guild.ownerId) {
        return interaction.editReply({ content: 'Target member has an equal or higher role than you.' });
      }
      if (targetMember.roles.highest.position >= botMember.roles.highest.position) {
        return interaction.editReply({ content: 'Target member has an equal or higher role than AXO.' });
      }
    }

    const muteRoleId = process.env.MUTE_ROLE_ID;

    try {
      switch (action) {
        case 'warn': {
          if (!targetMember) {
            return interaction.editReply({ content: 'That user is not currently in this server.' });
          }
          break;
        }

        case 'mute': {
          if (!muteRoleId) {
            return interaction.editReply({ content: 'Configuration error: `MUTE_ROLE_ID` is not set in `.env`.' });
          }
          if (!targetMember) {
            return interaction.editReply({ content: 'That user is not currently in this server.' });
          }
          const muteRole = guild.roles.cache.get(muteRoleId) || (await guild.roles.fetch(muteRoleId).catch(() => null));
          if (!muteRole || muteRole.position >= botMember.roles.highest.position) {
            return interaction.editReply({ content: 'Cannot assign `MUTE_ROLE_ID` — verify the role exists and sits below AXO.' });
          }

          await targetMember.roles.add(muteRoleId, `[${interaction.user.tag}] ${reason}`);

          if (!duration.permanent && duration.ms) {
            const expiresAt = new Date(Date.now() + duration.ms);
            const record = { guildId: guild.id, userId: targetId, expiresAt };
            await this.#db.collection('mod_mutes').updateOne(
              { guildId: guild.id, userId: targetId },
              { $set: record },
              { upsert: true }
            );
            this.#scheduleUnmute(interaction.client, record);
          } else {
            await this.#db.collection('mod_mutes').deleteOne({ guildId: guild.id, userId: targetId });
            const timerKey = `${guild.id}:${targetId}`;
            if (this.#muteTimers.has(timerKey)) {
              clearTimeout(this.#muteTimers.get(timerKey));
              this.#muteTimers.delete(timerKey);
            }
          }
          break;
        }

        case 'unmute': {
          if (!muteRoleId) {
            return interaction.editReply({ content: 'Configuration error: `MUTE_ROLE_ID` is not set in `.env`.' });
          }
          if (!targetMember) {
            return interaction.editReply({ content: 'That user is not currently in this server.' });
          }
          await targetMember.roles.remove(muteRoleId, `[${interaction.user.tag}] ${reason}`);
          await this.#db.collection('mod_mutes').deleteOne({ guildId: guild.id, userId: targetId });
          const timerKey = `${guild.id}:${targetId}`;
          if (this.#muteTimers.has(timerKey)) {
            clearTimeout(this.#muteTimers.get(timerKey));
            this.#muteTimers.delete(timerKey);
          }
          break;
        }

        case 'kick': {
          if (!targetMember) {
            return interaction.editReply({ content: 'That user is not currently in this server.' });
          }
          await this.#notifyUser(targetUser, guild.name, action, reason, 'N/A');
          await targetMember.kick(`[${interaction.user.tag}] ${reason}`);
          break;
        }

        case 'ban': {
          await this.#notifyUser(targetUser, guild.name, action, reason, duration.label);
          await guild.members.ban(targetId, {
            reason: `[${interaction.user.tag}] (${duration.label}) ${reason}`,
          });
          break;
        }

        case 'unban': {
          const existingBan = await guild.bans.fetch(targetId).catch(() => null);
          if (!existingBan) {
            return interaction.editReply({ content: `User \`${targetUser.tag}\` is not currently banned.` });
          }
          await guild.members.unban(targetId, `[${interaction.user.tag}] ${reason}`);
          break;
        }
      }

      if (action === 'warn' || action === 'mute' || action === 'unmute') {
        const appliedDuration = action === 'mute' ? duration.label : 'N/A';
        await this.#notifyUser(targetUser, guild.name, action, reason, appliedDuration);
      }

      const effectiveDuration = action === 'mute' || action === 'ban' ? duration.label : 'N/A';
      const meta = ACTION_META[action];
      const logEmbed = new BaseEmbed({
        title: meta.label,
        color: meta.color,
        footer: 'AXOLOSINT • Moderation System',
      })
        .addField('Target', `${targetUser.tag} (\`${targetUser.id}\`)`, true)
        .addField('Moderator', `${interaction.user.tag}`, true)
        .addField('Duration', `\`${effectiveDuration}\``, true)
        .addField('Reason', reason, false)
        .build();

      await this.#sendModLog(guild, logEmbed);
      await interaction.editReply(logEmbed);
    } catch (err) {
      console.error(`[Moderation] Failed executing ${action} on ${targetId}:`, err);
      await interaction.editReply({
        content: `Failed to execute \`${action}\`: ${err.message}`,
      });
    }
  }

  async #notifyUser(user, guildName, action, reason, durationLabel) {
    const meta = ACTION_META[action];
    const dmEmbed = new BaseEmbed({
      title: `${guildName} • ${meta.label}`,
      color: meta.color,
      footer: 'AXOLOSINT • Automated Moderation Notice',
    })
      .addField('Action', meta.label, true)
      .addField('Duration', `\`${durationLabel}\``, true)
      .addField('Reason', reason, false)
      .build();

    await user.send(dmEmbed).catch(() => {});
  }
}