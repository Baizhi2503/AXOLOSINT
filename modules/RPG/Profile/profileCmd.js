import crypto from 'node:crypto';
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
import { EMOJIS, formatAX, formatAXPlain } from '../../../core/emojis.js';
import { CARD_THEMES, IdCardRenderer } from './idCardRenderer.js';
import { DEFAULT_CUSTOMIZATION } from './profileService.js';
import { computeOperatorPerks } from './statPerks.js';

const LB_CATEGORIES = {
  level: { label: 'Operator Level & Clearance', emoji: EMOJIS.level, color: 0x33c6ff },
  netWorth: { label: 'Net Worth (Lifetime AX$)', emoji: EMOJIS.netWorth, color: 0xffd166 },
  wallet: { label: 'Wallet Balance (Liquid AX$)', emoji: EMOJIS.currency, color: 0x00e5a0 },
  kills: { label: 'Confirmed Kills', emoji: EMOJIS.weapon, color: 0xff5a3c },
  deaths: { label: 'Total Deaths', emoji: EMOJIS.ghost, color: 0x94a3b8 },
  average: { label: 'Cumulative Stat Average (All 5)', emoji: '🏆', color: 0xff4f9e },
  anger: { label: 'Anger', emoji: '🔥', color: 0xff3b30 },
  kindness: { label: 'Kindness', emoji: '💖', color: 0xff69b4 },
  charm: { label: 'Charm', emoji: '✨', color: 0x9b59b6 },
  intellect: { label: 'Intellect', emoji: '🧠', color: 0x33c6ff },
  joy: { label: 'Joy', emoji: '☀️', color: 0xf1c40f },
};

const MEDALS = ['🥇', '🥈', '🥉'];

export class ProfileCommand {
  #profileService;
  #cardCache = new Map();

  constructor(profileService) {
    this.#profileService = profileService;
    this.cooldown = 4;

    this.data = new SlashCommandBuilder()
      .setName('profile')
      .setDescription('Inspect operator profiles, tier perks, ID cards, and server leaderboards')
      .addSubcommand((sub) =>
        sub
          .setName('view')
          .setDescription('View an operator profile, vitals, active perks, and AXOLOSINT ID card')
          .addUserOption((opt) =>
            opt.setName('user').setDescription('Member whose profile you want to inspect (defaults to you)')
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName('leaderboard')
          .setDescription('View Top 10 rankings for Level, Kills, Deaths, Net Worth, or Stats')
          .addStringOption((opt) =>
            opt
              .setName('category')
              .setDescription('Leaderboard category to display')
              .addChoices(
                { name: '🎖️ Level', value: 'level' },
                { name: '💎 Net Worth', value: 'netWorth' },
                { name: '🪙 Wallet Balance', value: 'wallet' },
                { name: '🔫 Kills', value: 'kills' },
                { name: '👻 Deaths', value: 'deaths' },
                { name: '🏆 Cumulative Stat Average', value: 'average' },
                { name: '🔥 Anger', value: 'anger' },
                { name: '💖 Kindness', value: 'kindness' },
                { name: '✨ Charm', value: 'charm' },
                { name: '🧠 Intellect', value: 'intellect' },
                { name: '☀️ Joy', value: 'joy' }
              )
          )
      );
  }

  #computeCardHash(payload) {
    return crypto
      .createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex')
      .slice(0, 16);
  }

  #formatBar(value, showDecimal = true) {
    const num = Number(value) || 0;
    const clamped = Math.max(0, Math.min(100, num));
    const filled = Math.round(clamped / 10);
    const label = showDecimal ? clamped.toFixed(1) : `${Math.round(clamped)}%`;
    return `${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)} \`${label}\``;
  }

  #canGenerateCard(member, targetUserId, viewerUserId) {
    if (targetUserId === viewerUserId) return true;
    const modRoleId = process.env.MODERATOR_ROLE_ID;
    return Boolean(modRoleId && member?.roles?.cache?.has(modRoleId));
  }

  #buildProfileComponents(targetUserId, viewerMember, activeTheme = 'protocol_pink') {
    const viewerUserId = viewerMember.id;
    const isOwner = targetUserId === viewerUserId;
    const canGenerate = this.#canGenerateCard(viewerMember, targetUserId, viewerUserId);
    const rows = [];

    if (isOwner) {
      const themeSelect = new StringSelectMenuBuilder()
        .setCustomId(`profile:theme:${targetUserId}`)
        .setPlaceholder('Select ID Card Colorway...')
        .addOptions(
          Object.entries(CARD_THEMES).map(([key, meta]) => ({
            label: meta.name,
            value: key,
            default: key === activeTheme,
          }))
        );
      rows.push(new ActionRowBuilder().addComponents(themeSelect));
    }

    if (canGenerate || isOwner) {
      const buttonRow = new ActionRowBuilder();

      if (canGenerate) {
        buttonRow.addComponents(
          new ButtonBuilder()
            .setCustomId(`profile:idcard:${targetUserId}`)
            .setLabel('Generate ID Card')
            .setEmoji('🪪')
            .setStyle(ButtonStyle.Primary)
        );
      }

      if (isOwner) {
        buttonRow.addComponents(
          new ButtonBuilder()
            .setCustomId(`profile:customize:${targetUserId}`)
            .setLabel('Customize Profile')
            .setEmoji('✏️')
            .setStyle(ButtonStyle.Secondary)
        );
      }

      rows.push(buttonRow);
    }

    return rows;
  }

  #buildLeaderboardMenu(ownerId, activeCategory) {
    const select = new StringSelectMenuBuilder()
      .setCustomId(`profile:lb:${ownerId}`)
      .setPlaceholder('Switch Leaderboard Category...')
      .addOptions(
        Object.entries(LB_CATEGORIES).map(([key, meta]) => ({
          label: meta.label,
          value: key,
          emoji: meta.emoji,
          default: key === activeCategory,
        }))
      );

    return [new ActionRowBuilder().addComponents(select)];
  }

  #formatScoreForCategory(entry, category) {
    switch (category) {
      case 'level':
        return `**Lv.${entry.level ?? 1}** (\`${(entry.xp ?? 0).toLocaleString()} XP\`)`;
      case 'netWorth':
        return `**${formatAXPlain(entry.netWorth ?? 100)}**`;
      case 'wallet':
        return `**${formatAXPlain(entry.wallet ?? 100)}**`;
      case 'kills':
        return `**${entry.kills ?? 0}** Kills`;
      case 'deaths':
        return `**${entry.deaths ?? 0}** Deaths`;
      case 'average':
        return `**${(entry.averageScore ?? 10).toFixed(1)}** avg`;
      default:
        return `**${Number(entry.stats?.[category] ?? 10).toFixed(1)}** / 100`;
    }
  }

  async #renderLeaderboard(guild, viewerId, category) {
    const meta = LB_CATEGORIES[category] || LB_CATEGORIES.level;
    const [topEntries, callerRank] = await Promise.all([
      this.#profileService.getLeaderboard(guild.id, category, 10),
      this.#profileService.getUserRank(guild.id, viewerId, category),
    ]);

    const lines = topEntries.length
      ? topEntries.map((entry, idx) => {
          const rankBadge = MEDALS[idx] || `\`#${String(idx + 1).padStart(2, '0')}\``;
          const agentTag = entry.agentNumber
            ? `\`#${String(entry.agentNumber).padStart(2, '0')}\``
            : '';
          return `${rankBadge} ${agentTag} <@${entry.userId}> — ${meta.emoji} ${this.#formatScoreForCategory(entry, category)}`;
        })
      : ['*No operator records found yet.*'];

    return new BaseEmbed({
      title: `${meta.emoji} AXOLOSINT Leaderboard • ${meta.label}`,
      description: lines.join('\n'),
      color: meta.color,
      footer: `Your Rank: #${callerRank.rank} (${callerRank.score}) • Updates every 20s`,
    }).build();
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Profiles can only be viewed inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const sub = interaction.options.getSubcommand();
    await interaction.deferReply();
    await this.#profileService.flushWrites();

    if (sub === 'leaderboard') {
      const category = interaction.options.getString('category') || 'level';
      const embedBuilt = await this.#renderLeaderboard(interaction.guild, interaction.user.id, category);

      await interaction.editReply({
        ...embedBuilt,
        components: this.#buildLeaderboardMenu(interaction.user.id, category),
        allowedMentions: { users: [] },
      });
      return;
    }

    const targetUser = interaction.options.getUser('user') || interaction.user;
    const member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    const profile = await this.#profileService.getOrCreateProfile(interaction.guild.id, targetUser.id);
    const perks = computeOperatorPerks(profile, member);

    const joinedUnix = member?.joinedTimestamp ? Math.floor(member.joinedTimestamp / 1000) : null;
    const joinedDisplay = joinedUnix ? `<t:${joinedUnix}:D> (<t:${joinedUnix}:R>)` : 'Unknown';

    const { stats, customization } = profile;
    const cleanQuote = (customization.quote || '').replace(/^["']+|["']+$/g, '');

    const embedBuilt = new BaseEmbed({
      title: `🪪 Operator Profile • ${member?.displayName || targetUser.username}`,
      description: `> *"${cleanQuote}"*`,
      color: 0xff4f9e,
      footer: `AXOLOSINT • Lv.${profile.level} • K/D: ${profile.kills}/${profile.deaths}`,
    })
      .addField('Joined Server', joinedDisplay, true)
      .addField('Dream Role', `\`${customization.dreamRole}\``, true)
      .addField('Best Friend', `${customization.bestFriend}`, true)
      .addField(
        'Vitals, Economy & Combat',
        [
          `${EMOJIS.health} **Health:** ${this.#formatBar(profile.health, false)}`,
          `${EMOJIS.stamina} **Stamina:** ${this.#formatBar(profile.stamina, false)}`,
          `${EMOJIS.level} **Level:** \`Lv.${profile.level}\` (${EMOJIS.xp} \`${profile.xp.toLocaleString()} XP\`)  •  ⚔️ **K/D:** \`${profile.kills} / ${profile.deaths}\``,
          `💳 **Wallet:** ${formatAX(profile.wallet)}  •  ${EMOJIS.netWorth} **Net Worth:** ${formatAX(profile.netWorth)}`,
        ].join('\n'),
        false
      )
      .addField(
        'Operator Stats',
        [
          `🔥 **Anger:** ${this.#formatBar(stats.anger, true)}`,
          `💖 **Kindness:** ${this.#formatBar(stats.kindness, true)}`,
          `✨ **Charm:** ${this.#formatBar(stats.charm, true)}`,
          `🧠 **Intellect:** ${this.#formatBar(stats.intellect, true)}`,
          `☀️ **Joy:** ${this.#formatBar(stats.joy, true)}`,
        ].join('\n'),
        false
      )
      .addField(
        'Active Stat Tier Perks',
        [
          `☕ **Cafe Discount:** \`${perks.cafeDiscountPct}%\`  •  🧪 **Potion Power:** \`${perks.potionBonusMultiplier}x\``,
          `🔫 **Weapon Damage:** \`${perks.damageMultiplier}x\`  •  📈 **Stock Edge:** \`${perks.stockEdgePct}%\`  •  ☀️ **Stat Growth:** \`${perks.joyStatMultiplier}x\``,
        ].join('\n'),
        false
      )
      .addField('Likes', customization.likes, true)
      .addField('Dislikes', customization.dislikes, true)
      .build();

    embedBuilt.embeds[0].setThumbnail(targetUser.displayAvatarURL({ extension: 'png', size: 256 }));

    await interaction.editReply({
      ...embedBuilt,
      components: this.#buildProfileComponents(targetUser.id, interaction.member, customization.theme),
    });
  }

  async handleSelectMenu(interaction) {
    const [, action, targetUserId] = interaction.customId.split(':');

    if (action === 'lb') {
      if (interaction.user.id !== targetUserId) {
        return interaction.reply({
          content: 'Run `/profile leaderboard` yourself to switch categories!',
          flags: MessageFlags.Ephemeral,
        });
      }

      const chosenCategory = interaction.values[0];
      const embedBuilt = await this.#renderLeaderboard(interaction.guild, interaction.user.id, chosenCategory);

      await interaction.update({
        ...embedBuilt,
        components: this.#buildLeaderboardMenu(targetUserId, chosenCategory),
        allowedMentions: { users: [] },
      });
      return;
    }

    if (action !== 'theme') return;

    if (interaction.user.id !== targetUserId) {
      return interaction.reply({
        content: 'You can only change the card theme on your own profile!',
        flags: MessageFlags.Ephemeral,
      });
    }

    const chosenTheme = interaction.values[0];
    await this.#profileService.setTheme(interaction.guild.id, targetUserId, chosenTheme);

    await interaction.update({
      components: this.#buildProfileComponents(targetUserId, interaction.member, chosenTheme),
    });
  }

  async handleButton(interaction) {
    const [, action, targetUserId] = interaction.customId.split(':');

    if (action === 'idcard') {
      if (!this.#canGenerateCard(interaction.member, targetUserId, interaction.user.id)) {
        return interaction.reply({
          content: 'Only the profile owner or a moderator can generate this ID card.',
          flags: MessageFlags.Ephemeral,
        });
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await this.#profileService.flushWrites();

      const targetUser = await interaction.client.users.fetch(targetUserId).catch(() => null);
      if (!targetUser) {
        return interaction.editReply({ content: 'Could not find that user.' });
      }

      const member = await interaction.guild.members.fetch(targetUserId).catch(() => null);
      const profile = await this.#profileService.getOrCreateProfile(interaction.guild.id, targetUserId);

      const joinedDate = member?.joinedAt
        ? member.joinedAt.toISOString().slice(0, 10)
        : 'Unknown';

      const renderInput = {
        username: member?.displayName || targetUser.username,
        userId: targetUser.id,
        agentNumber: profile.agentNumber,
        avatarUrl: targetUser.displayAvatarURL({ extension: 'png', size: 512 }),
        joinedDate,
        netWorth: profile.netWorth,
        level: profile.level,
        stats: profile.stats,
        customization: profile.customization,
      };

      const cacheKey = `${targetUser.id}:${this.#computeCardHash(renderInput)}`;
      let cachedBuffer = this.#cardCache.get(cacheKey);

      if (!cachedBuffer) {
        const rendered = await new IdCardRenderer().render(renderInput);
        cachedBuffer = rendered.attachment;
        this.#cardCache.set(cacheKey, cachedBuffer);
        setTimeout(() => this.#cardCache.delete(cacheKey), 10 * 60 * 1000);
      }

      const cardAttachment = new AttachmentBuilder(cachedBuffer, {
        name: 'axolosint-id-card.gif',
      });

      try {
        await interaction.user.send({
          content: `🪪 **AXOLOSINT Operator Card for <@${targetUser.id}>**`,
          files: [cardAttachment],
        });

        await interaction.editReply({
          content: '📩 **Check your DMs!** I sent your animated AXOLOSINT ID card there so you can save or favorite it.',
        });
      } catch {
        await interaction.editReply({
          content: '❌ I couldn’t DM you! Please **turn on your Direct Messages** for this server and click **Generate ID Card** again.',
        });
      }
      return;
    }

    if (action === 'customize') {
      if (interaction.user.id !== targetUserId) {
        return interaction.reply({
          content: 'You can only customize your own profile!',
          flags: MessageFlags.Ephemeral,
        });
      }

      const profile = await this.#profileService.getOrCreateProfile(interaction.guild.id, targetUserId);
      const c = profile.customization;

      const modal = new ModalBuilder()
        .setCustomId(`profile:modal:${targetUserId}`)
        .setTitle('Customize Your AXOLOSINT Profile');

      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('likes')
            .setLabel('Likes')
            .setStyle(TextInputStyle.Short)
            .setMaxLength(100)
            .setValue(c.likes === 'Not set yet' ? '' : c.likes)
            .setRequired(false)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('dislikes')
            .setLabel('Dislikes')
            .setStyle(TextInputStyle.Short)
            .setMaxLength(100)
            .setValue(c.dislikes === 'Not set yet' ? '' : c.dislikes)
            .setRequired(false)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('dreamRole')
            .setLabel('Dream Cybersecurity Role')
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('e.g. Red Teamer, SOC Analyst, Malware Researcher')
            .setMaxLength(60)
            .setValue(c.dreamRole === 'OPERATOR' ? '' : c.dreamRole)
            .setRequired(false)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('quote')
            .setLabel('Personal Quote (no outer quotes needed)')
            .setStyle(TextInputStyle.Short)
            .setMaxLength(100)
            .setValue(c.quote === 'Exploring the digital frontier.' ? '' : c.quote)
            .setRequired(false)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('bestFriend')
            .setLabel('Best Friend from AXOLOSINT')
            .setStyle(TextInputStyle.Short)
            .setMaxLength(40)
            .setValue(c.bestFriend === 'AXO' ? '' : c.bestFriend)
            .setRequired(false)
        )
      );

      await interaction.showModal(modal);
    }
  }

  async handleModal(interaction) {
    const [, , targetUserId] = interaction.customId.split(':');
    if (interaction.user.id !== targetUserId) {
      return interaction.reply({
        content: 'This customization modal does not belong to you.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const likes = interaction.fields.getTextInputValue('likes').trim();
    const dislikes = interaction.fields.getTextInputValue('dislikes').trim();
    const dreamRole = interaction.fields.getTextInputValue('dreamRole').trim();
    const quote = interaction.fields.getTextInputValue('quote').trim().replace(/^["']+|["']+$/g, '');
    const bestFriend = interaction.fields.getTextInputValue('bestFriend').trim();

    await this.#profileService.updateCustomization(interaction.guild.id, targetUserId, {
      likes: likes || DEFAULT_CUSTOMIZATION.likes,
      dislikes: dislikes || DEFAULT_CUSTOMIZATION.dislikes,
      dreamRole: dreamRole || DEFAULT_CUSTOMIZATION.dreamRole,
      quote: quote || DEFAULT_CUSTOMIZATION.quote,
      bestFriend: bestFriend || DEFAULT_CUSTOMIZATION.bestFriend,
    });

    await interaction.editReply({
      content: '✅ Your operator dossier has been updated! Click **Generate ID Card** to render your new Valorant-style badge.',
    });
  }
}