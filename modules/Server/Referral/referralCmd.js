import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';
import { ReferralCrypto } from './referralCrypto.js';

export class ReferralCommand {
  #db;
  #crypto;

  constructor(db) {
    this.#db = db;
    this.#crypto = new ReferralCrypto();
    this.cooldown = 10;

    this.data = new SlashCommandBuilder()
      .setName('referral')
      .setDescription('Generate an encrypted one-time referral cipher via the Referral Support Server')
      .addStringOption((opt) =>
        opt
          .setName('to_whom')
          .setDescription('Recipient @mention or 17–20 digit Discord User ID')
          .setRequired(true)
          .setMaxLength(32)
      );
  }

  #extractUserId(rawInput) {
    const match = rawInput.trim().match(/^(?:<@!?)?(\d{17,20})>?$/);
    return match ? match[1] : null;
  }

  async #resolveInviteChannel(guild, preferredChannelId = null) {
    if (preferredChannelId) {
      const ch =
        guild.channels.cache.get(preferredChannelId) ||
        (await guild.channels.fetch(preferredChannelId).catch(() => null));
      if (ch && 'createInvite' in ch) return ch;
    }

    if (guild.systemChannel && 'createInvite' in guild.systemChannel) {
      return guild.systemChannel;
    }

    const channels = guild.channels.cache.size
      ? guild.channels.cache
      : await guild.channels.fetch();

    return (
      channels.find(
        (c) =>
          c &&
          (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement) &&
          c.permissionsFor(guild.members.me)?.has(PermissionFlagsBits.CreateInstantInvite)
      ) || null
    );
  }

  async #createSingleUseInvite(guild, preferredChannelId, maxAgeSeconds, reason) {
    const channel = await this.#resolveInviteChannel(guild, preferredChannelId);
    if (!channel) return null;

    return channel.createInvite({
      maxUses: 1,
      maxAge: maxAgeSeconds,
      unique: true,
      reason,
    });
  }

  async #logReferralEvent(guild, inviterUser, applicantUser, statusText) {
    const logChannelId = process.env.STATS_LOG_CHANNEL_ID || process.env.MOD_LOG_CHANNEL_ID;
    if (!logChannelId) return;

    const ch =
      guild.channels.cache.get(logChannelId) ||
      (await guild.channels.fetch(logChannelId).catch(() => null));
    if (!ch || !ch.isTextBased()) return;

    const embed = new BaseEmbed({
      title: '🔐 Referral Gateway Telemetry',
      color: 0xff4f9e,
      footer: 'AXOLOSINT • Encrypted Referral System',
    })
      .addField('Invited By', `${inviterUser.tag} (\`${inviterUser.id}\`)`, true)
      .addField('Applicant', `${applicantUser.tag} (\`${applicantUser.id}\`)`, true)
      .addField('Status', statusText, false)
      .build();

    await ch.send(embed).catch(() => {});
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Referrals can only be initiated inside the main server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const supportGuildId = process.env.REFERRAL_SUPPORT_SERVER_ID;
    if (!supportGuildId) {
      return interaction.reply({
        content: '❌ Server configuration error: `REFERRAL_SUPPORT_SERVER_ID` is not set in `.env`.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const rawTarget = interaction.options.getString('to_whom', true);
    const targetId = this.#extractUserId(rawTarget);

    if (!targetId) {
      return interaction.reply({
        content: 'Invalid `to_whom` input. Provide a valid `@mention` or 17–20 digit Discord User ID.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (targetId === interaction.user.id) {
      return interaction.reply({
        content: 'You cannot generate a referral for yourself.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const { guild } = interaction;
    const alreadyInMain = await guild.members.fetch(targetId).catch(() => null);
    if (alreadyInMain) {
      return interaction.editReply({
        content: `**${alreadyInMain.user.tag}** is already a member of **${guild.name}**!`,
      });
    }

    const targetUser = await interaction.client.users.fetch(targetId).catch(() => null);
    if (!targetUser) {
      return interaction.editReply({
        content: `Could not find any Discord user with ID \`${targetId}\`.`,
      });
    }

    if (targetUser.bot) {
      return interaction.editReply({
        content: 'You cannot refer a bot account.',
      });
    }

    const supportGuild = await interaction.client.guilds.fetch(supportGuildId).catch(() => null);
    if (!supportGuild) {
      return interaction.editReply({
        content: '❌ AXO could not access the Referral Support Server (`REFERRAL_SUPPORT_SERVER_ID`).',
      });
    }

    const supportInvite = await this.#createSingleUseInvite(
      supportGuild,
      process.env.REFERRAL_SUPPORT_CHANNEL_ID || null,
      900,
      `Support gatehouse invite for ${targetUser.tag} (${targetUser.id}) initiated by ${interaction.user.tag}`
    ).catch(() => null);

    if (!supportInvite) {
      return interaction.editReply({
        content: '❌ AXO could not generate an invite link for the Referral Support Server.',
      });
    }

    const step1Embed = new BaseEmbed({
      title: '🛡️ Step 1 • Referral Support Server Handshake',
      description: [
        `Please make sure the user you want to invite in the referral support server so that AXO will be able to dm them the referral confirmation.`,
        `**Target Applicant:** **${targetUser.tag}** (\`${targetUser.id}\`)`,
        `**Single-Use Support Server Invite (15m):** ${supportInvite.url}`,
        `Once they confirm they have joined the Referral Support Server, click **Send Cipher** below.`,
      ].join('\n\n'),
      color: 0x33c6ff,
      footer: 'AXOLOSINT • Two-Stage Referral Protocol',
    }).build();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`referral:send:${interaction.user.id}:${targetUser.id}:${guild.id}`)
        .setLabel('Send Cipher')
        .setEmoji('🔐')
        .setStyle(ButtonStyle.Primary)
    );

    try {
      await interaction.user.send({
        ...step1Embed,
        components: [row],
      });

      await interaction.editReply({
        content: `📩 **Check your DMs!** I sent the Referral Support Server invite and the **Send Cipher** button there for **${targetUser.tag}**.`,
      });
    } catch {
      await interaction.editReply({
        content: '❌ I couldn’t DM you the referral instructions! Please **enable your Direct Messages** for this server and run `/referral` again.',
      });
    }
  }

  async handleButton(interaction) {
    const parts = interaction.customId.split(':');
    const action = parts[1];

    if (action === 'send') {
      const [, , inviterId, targetId, mainGuildId] = parts;

      if (interaction.user.id !== inviterId) {
        return interaction.reply({
          content: 'Only the person who initiated this referral can click **Send Cipher**.',
          flags: MessageFlags.Ephemeral,
        });
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const supportGuildId = process.env.REFERRAL_SUPPORT_SERVER_ID;
      const supportGuild = supportGuildId
        ? await interaction.client.guilds.fetch(supportGuildId).catch(() => null)
        : null;

      if (!supportGuild) {
        return interaction.editReply({
          content: '❌ Could not resolve the Referral Support Server.',
        });
      }

      const inSupportServer = await supportGuild.members.fetch(targetId).catch(() => null);
      if (!inSupportServer) {
        return interaction.editReply({
          content:
            `⚠️ <@${targetId}> has **not joined** **${supportGuild.name}** yet!\n` +
            `Have them join using the single-use invite sent above first, then click **Send Cipher** again.`,
        });
      }

      const mainGuild = await interaction.client.guilds.fetch(mainGuildId).catch(() => null);
      if (!mainGuild) {
        return interaction.editReply({
          content: '❌ Could not resolve the main server.',
        });
      }

      const targetUser = await interaction.client.users.fetch(targetId).catch(() => null);
      if (!targetUser) {
        return interaction.editReply({
          content: '❌ Could not resolve the target applicant.',
        });
      }

      const { cipherText, cipherHash, expiresAt } = this.#crypto.mintCipher({
        inviterId: interaction.user.id,
        targetId: targetUser.id,
        guildId: mainGuild.id,
      });

      await this.#db.collection('referral_ciphers').insertOne({
        _id: cipherHash,
        inviterId: interaction.user.id,
        targetId: targetUser.id,
        guildId: mainGuild.id,
        createdAt: new Date(),
        expiresAt,
      });

      const referrerDmEmbed = new BaseEmbed({
        title: '🔐 One-Time Referral Cipher Ready',
        description: [
          `Forward this encrypted one-time cipher to **${targetUser.tag}** (\`${targetUser.id}\`).`,
          `• **Randomized AES-256-GCM** — unique every generation`,
          `• **Strictly Single-Use** — destroyed immediately upon redemption`,
          `\`\`\`\n${cipherText}\`\`\``,
        ].join('\n\n'),
        color: 0xff4f9e,
        footer: 'AXOLOSINT • One-Time Cipher Dispatch',
      }).build();

      try {
        await interaction.user.send(referrerDmEmbed);
      } catch {
        await this.#db.collection('referral_ciphers').deleteOne({ _id: cipherHash });
        return interaction.editReply({
          content: '❌ I couldn’t DM you the cipher! Please **enable your DMs** and click **Send Cipher** again.',
        });
      }

      const applicantDmEmbed = new BaseEmbed({
        title: `💌 Referral Confirmation • ${mainGuild.name}`,
        description: [
          `**${interaction.user.tag}** has initiated an encrypted referral for you.`,
          `Ask **${interaction.user.tag}** for your one-time cipher, then click **Verify Cipher** below to claim your single-use invite link to **${mainGuild.name}**.`,
        ].join('\n\n'),
        color: 0x33c6ff,
        footer: 'AXOLOSINT • Encrypted Referral Gateway',
      }).build();

      const verifyRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`referral:verify:${mainGuild.id}`)
          .setLabel('Verify Cipher')
          .setEmoji('🔑')
          .setStyle(ButtonStyle.Success)
      );

      try {
        await targetUser.send({
          ...applicantDmEmbed,
          components: [verifyRow],
        });
      } catch {
        await this.#db.collection('referral_ciphers').deleteOne({ _id: cipherHash });
        return interaction.editReply({
          content:
            `❌ I couldn’t DM **${targetUser.tag}**!\n` +
            `Make sure they have **Server Member DMs enabled** in **${supportGuild.name}**, then click **Send Cipher** again.`,
        });
      }

      await interaction.editReply({
        content:
          `✅ **Cipher Dispatched!**\n` +
          `1. Check your DMs for the encrypted cipher and forward it to **${targetUser.tag}**.\n` +
          `2. I have already DMed **${targetUser.tag}** with the **Verify Cipher** prompt.`,
      });
      return;
    }

    if (action === 'verify') {
      const [, , mainGuildId] = parts;

      const modal = new ModalBuilder()
        .setCustomId(`referral:modal:${mainGuildId}`)
        .setTitle('AXOLOSINT Cipher Verification');

      const codeInput = new TextInputBuilder()
        .setCustomId('referral_cipher')
        .setLabel('Paste Your One-Time Encrypted Cipher')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('AXO-...')
        .setMinLength(20)
        .setMaxLength(400)
        .setRequired(true);

      modal.addComponents(new ActionRowBuilder().addComponents(codeInput));
      await interaction.showModal(modal);
    }
  }

  async handleModal(interaction) {
    const [, , expectedGuildId] = interaction.customId.split(':');
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const rawCipher = interaction.fields
      .getTextInputValue('referral_cipher')
      .replace(/[`\s\r\n]+/g, '')
      .trim();
    const verified = this.#crypto.verifyAndDecrypt(rawCipher);

    if (!verified.valid) {
      return interaction.editReply({
        content: `❌ **Verification Failed:** ${verified.reason}`,
      });
    }

    if (verified.targetId !== interaction.user.id) {
      return interaction.editReply({
        content: '❌ **Access Denied:** This cipher was encrypted exclusively for another Discord account.',
      });
    }

    if (expectedGuildId && verified.guildId !== expectedGuildId) {
      return interaction.editReply({
        content: '❌ **Invalid Target:** This cipher does not belong to this server.',
      });
    }

    const mainGuild = await interaction.client.guilds.fetch(verified.guildId).catch(() => null);
    if (!mainGuild) {
      return interaction.editReply({
        content: '❌ Could not connect to the main server. Please contact staff.',
      });
    }

    const deleteRes = await this.#db
      .collection('referral_ciphers')
      .findOneAndDelete({ _id: verified.cipherHash });

    const burnedRecord = deleteRes && 'value' in deleteRes ? deleteRes.value : deleteRes;

    if (!burnedRecord) {
      return interaction.editReply({
        content: '❌ **Cipher Invalid or Already Burned:** This one-time cipher has already been used or expired.',
      });
    }

    const invite = await this.#createSingleUseInvite(
      mainGuild,
      process.env.REFERRAL_INVITE_CHANNEL_ID || process.env.WELCOME_CHANNEL_ID || null,
      3600, // 1 hour, 1 use
      `Verified one-time referral for ${interaction.user.tag} (${interaction.user.id}) invited by ${verified.inviterId}`
    ).catch(() => null);

    if (!invite) {
      await this.#db.collection('referral_ciphers').insertOne(burnedRecord).catch(() => {});
      return interaction.editReply({
        content: '❌ Cipher verified, but AXO could not generate a main server invite link. Please notify staff.',
      });
    }

    const inviterUser = await interaction.client.users
      .fetch(verified.inviterId)
      .catch(() => ({ tag: 'Unknown', id: verified.inviterId }));

    await this.#logReferralEvent(
      mainGuild,
      inviterUser,
      interaction.user,
      `✅ Cipher Burned & Single-Use Invite Issued (\`${invite.code}\`)`
    );

    await interaction.editReply({
      content: [
        `✅ **Cipher Verified & Burned! Welcome to ${mainGuild.name}.**`,
        `Here is your **single-use invite link** (expires in 1 hour — valid for 1 join only):`,
        `${invite.url}`,
      ].join('\n\n'),
    });
  }
}