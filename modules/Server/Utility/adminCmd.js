import crypto from 'node:crypto';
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
import { EMOJIS, formatAX, formatAXPlain } from '../../../core/emojis.js';
import { STAT_KEYS, round1 } from '../../RPG/Profile/profileService.js';
import { LEVEL_MILESTONES, MAX_LEVEL, getMilestoneForLevel, xpRequiredForLevel } from '../../RPG/Level/levelConfig.js';
import { STOCK_COMPANIES } from '../../RPG/Economy/economyData.js';
import { ensureModerator } from './modGuard.js';

const SESSION_TTL_MS = 15 * 60 * 1000;

export class AdminCommand {
  #db;
  #sessions = new Map();

  constructor(db) {
    this.#db = db;
    this.cooldown = 3;

    this.data = new SlashCommandBuilder()
      .setName('admin')
      .setDescription('For testing only')
      .addUserOption((opt) =>
        opt
          .setName('target')
          .setDescription('Target operator to inspect or modify (defaults to you)')
          .setRequired(false)
      )
      .addBooleanOption((opt) =>
        opt
          .setName('all')
          .setDescription('Apply staged actions to ALL non-bot server members')
          .setRequired(false)
      );
  }

  #createSession(adminId, guildId, channelId, targetUser, isAll = false) {
    const id = crypto.randomBytes(6).toString('hex');
    const session = {
      id,
      adminId,
      guildId,
      channelId,
      isAll,
      targetId: isAll ? 'ALL' : targetUser.id,
      targetTag: isAll ? 'All Server Members' : targetUser.tag,
      targetAvatar: isAll ? null : targetUser.displayAvatarURL({ extension: 'png', size: 256 }),
      actions: [],
      timer: null,
    };

    this.#refreshTimeout(session);
    this.#sessions.set(id, session);
    return session;
  }

  #refreshTimeout(session) {
    if (session.timer) clearTimeout(session.timer);
    session.timer = setTimeout(() => {
      this.#sessions.delete(session.id);
    }, SESSION_TTL_MS);
  }

  #buildPanelPayload(session) {
    const actionLines = session.actions.length
      ? session.actions.map((act, idx) => `\`${idx + 1}.\` ${act.summary}`)
      : ['*No actions staged yet. Click **Give** or **Set** below to queue changes.*'];

    const embedBuilt = new BaseEmbed({
      title: '🛠️ AXOLOSINT • Testing Control Panel',
      description: [
        session.isAll
          ? '**Target Users:** 🌐 **ALL Server Members** (non-bot)'
          : `**Target User:** <@${session.targetId}> (\`${session.targetTag}\` • \`${session.targetId}\`)`,
        '',
        '**Staged Actions:**',
        ...actionLines,
      ].join('\n'),
      color: 0xff4f9e,
      footer: 'Ephemeral Session • Changes apply only when Execute is clicked',
    }).build();

    if (session.targetAvatar) {
      embedBuilt.embeds[0].setThumbnail(session.targetAvatar);
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`admin:give:${session.id}`)
        .setLabel('Give')
        .setEmoji('🎁')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`admin:set:${session.id}`)
        .setLabel('Set')
        .setEmoji('🎛️')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`admin:execute:${session.id}`)
        .setLabel('Execute')
        .setEmoji('⚡')
        .setStyle(ButtonStyle.Success)
        .setDisabled(session.actions.length === 0),
      new ButtonBuilder()
        .setCustomId(`admin:spawn_chest:${session.id}`)
        .setLabel('Spawn Chest')
        .setEmoji('🧰')
        .setStyle(ButtonStyle.Secondary)
    );

    return {
      ...embedBuilt,
      components: [row],
    };
  }

  async execute(interaction) {
    if (!(await ensureModerator(interaction))) return;

    const isAll = interaction.options.getBoolean('all') ?? false;
    const targetUser = interaction.options.getUser('target') || interaction.user;
    if (!isAll && targetUser.bot) {
      return interaction.reply({
        content: 'Bot accounts do not have operator profiles.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const session = this.#createSession(
      interaction.user.id,
      interaction.guild.id,
      interaction.channelId,
      targetUser,
      isAll
    );

    await interaction.reply({
      ...this.#buildPanelPayload(session),
      flags: MessageFlags.Ephemeral,
    });
  }

  async handleButton(interaction) {
    const [, action, sessionId] = interaction.customId.split(':');
    const session = this.#sessions.get(sessionId);

    if (!session) {
      return interaction.reply({
        content: '⏳ This admin panel session expired. Run `/admin` again.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (interaction.user.id !== session.adminId) {
      return interaction.reply({
        content: 'This admin panel belongs to another moderator.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!(await ensureModerator(interaction))) return;
    this.#refreshTimeout(session);

    if (action === 'give') {
      const modal = new ModalBuilder()
        .setCustomId(`admin:modal_give:${session.id}`)
        .setTitle('Stage Give Action');

      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('give_type')
            .setLabel('Type (money, xp, item, or shares)')
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('money')
            .setRequired(true)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('give_key')
            .setLabel('Item Key or Stock Ticker (blank for money/xp)')
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('e.g. revive_token, mute_hammer, box_tier_4, NBYT')
            .setRequired(false)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('give_qty')
            .setLabel('Quantity / Amount')
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('500')
            .setRequired(true)
        )
      );

      await interaction.showModal(modal);
      return;
    }

    if (action === 'set') {
      const modal = new ModalBuilder()
        .setCustomId(`admin:modal_set:${session.id}`)
        .setTitle('Stage Set Action');

      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('set_field')
            .setLabel('Target Field (stat, health, stamina, level)')
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('anger, kindness, charm, intellect, joy, health, stamina, level')
            .setRequired(true)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('set_value')
            .setLabel('Exact Value to Set')
            .setStyle(TextInputStyle.Short)
            .setPlaceholder('75')
            .setRequired(true)
        )
      );

      await interaction.showModal(modal);
      return;
    }

    if (action === 'spawn_chest') {
      if (!interaction.client.chestService) {
        return interaction.reply({
          content: '❌ Chest service is not available.',
          flags: MessageFlags.Ephemeral,
        });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const record = await interaction.client.chestService.spawnChest(interaction.channel, interaction.guild.id);
      return interaction.editReply({
        content: `🧰 Spawned chest \`#${record.chestId}\` (${record.cipherName}) in <#${interaction.channelId}>.`,
      });
    }

    if (action === 'execute') {
      await interaction.deferUpdate();
      const executedResults = await this.#runSessionActions(interaction, session);

      if (session.timer) clearTimeout(session.timer);
      this.#sessions.delete(session.id);

      const doneEmbed = new BaseEmbed({
        title: '✅ Admin Actions Executed',
        description: [
          session.isAll
            ? '**Target:** 🌐 **ALL Server Members**'
            : `**Target:** <@${session.targetId}> (\`${session.targetTag}\`)`,
          '',
          '**Applied Changes:**',
          ...executedResults.map((line) => `• ${line}`),
        ].join('\n'),
        color: 0x00e5a0,
        footer: 'AXOLOSINT • Ephemeral Execution Receipt',
      }).build();

      await interaction.editReply({
        ...doneEmbed,
        components: [],
      });
    }
  }

  async handleModal(interaction) {
    const [, modalKind, sessionId] = interaction.customId.split(':');
    const session = this.#sessions.get(sessionId);

    if (!session) {
      return interaction.reply({
        content: '⏳ This admin panel session expired. Run `/admin` again.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (interaction.user.id !== session.adminId) {
      return interaction.reply({
        content: 'This modal does not belong to your session.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!(await ensureModerator(interaction))) return;
    this.#refreshTimeout(session);

    if (modalKind === 'modal_give') {
      const rawType = interaction.fields.getTextInputValue('give_type').trim().toLowerCase();
      const rawKey = interaction.fields.getTextInputValue('give_key').trim();
      const qty = Number(interaction.fields.getTextInputValue('give_qty').trim());

      if (!Number.isFinite(qty) || qty <= 0) {
        return interaction.reply({
          content: '❌ Quantity must be a positive number.',
          flags: MessageFlags.Ephemeral,
        });
      }

      if (rawType === 'money' || rawType === 'ax' || rawType === 'coins') {
        const cleanAmt = round1(qty);
        session.actions.push({
          kind: 'give_money',
          amount: cleanAmt,
          summary: `Give **${formatAXPlain(cleanAmt)}**`,
        });
      } else if (rawType === 'xp') {
        const cleanXp = Math.floor(qty);
        session.actions.push({
          kind: 'give_xp',
          amount: cleanXp,
          summary: `Give **+${cleanXp.toLocaleString()} XP**`,
        });
      } else if (rawType === 'item') {
        if (!rawKey) {
          return interaction.reply({
            content: '❌ Provide an item key (e.g. `revive_token`, `mute_hammer`, `box_tier_3`).',
            flags: MessageFlags.Ephemeral,
          });
        }
        const cleanItem = rawKey.toLowerCase().replace(/^weapon_/, '');
        const count = Math.floor(qty);
        session.actions.push({
          kind: 'give_item',
          itemKey: cleanItem,
          amount: count,
          summary: `Give **${count}x \`${cleanItem}\`**`,
        });
      } else if (rawType === 'shares' || rawType === 'stock' || rawType === 'stocks') {
        const q = rawKey.toUpperCase();
        const found =
          STOCK_COMPANIES.find((c) => c.ticker === q) ||
          STOCK_COMPANIES.find((c) => c.name.toUpperCase().includes(q) && q.length >= 3);
        if (!found) {
          return interaction.reply({
            content: `❌ Unknown company or ticker: \`${rawKey}\`.`,
            flags: MessageFlags.Ephemeral,
          });
        }
        const count = Math.floor(qty);
        session.actions.push({
          kind: 'give_shares',
          ticker: found.ticker,
          amount: count,
          summary: `Give **${count} shares** of **${found.ticker}** (${found.name})`,
        });
      } else {
        return interaction.reply({
          content: '❌ Invalid type. Use `money`, `xp`, `item`, or `shares`.',
          flags: MessageFlags.Ephemeral,
        });
      }

      await interaction.update(this.#buildPanelPayload(session));
      return;
    }

    if (modalKind === 'modal_set') {
      const field = interaction.fields.getTextInputValue('set_field').trim().toLowerCase();
      const value = Number(interaction.fields.getTextInputValue('set_value').trim());

      if (!Number.isFinite(value)) {
        return interaction.reply({
          content: '❌ Value must be a valid number.',
          flags: MessageFlags.Ephemeral,
        });
      }

      const validFields = [...STAT_KEYS, 'health', 'stamina', 'level', 'wallet'];
      if (!validFields.includes(field)) {
        return interaction.reply({
          content: `❌ Invalid field. Choose from: \`${validFields.join(', ')}\`.`,
          flags: MessageFlags.Ephemeral,
        });
      }

      const cleanVal =
        field === 'level'
          ? Math.max(1, Math.min(MAX_LEVEL, Math.floor(value)))
          : field === 'wallet'
            ? Math.max(0, round1(value))
            : Math.max(0, Math.min(100, round1(value)));

      session.actions.push({
        kind: 'set_field',
        field,
        value: cleanVal,
        summary: `Set **${field.toUpperCase()}** to \`${cleanVal}\``,
      });

      await interaction.update(this.#buildPanelPayload(session));
    }
  }

  async #syncLevelMilestoneRole(guild, userId, level) {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) return getMilestoneForLevel(level);

    const botMember = guild.members.me;
    const currentMilestone = getMilestoneForLevel(level);
    const targetRoleId = process.env[currentMilestone.envKey]?.trim();
    const allMilestoneIds = LEVEL_MILESTONES.map((m) => process.env[m.envKey]?.trim()).filter(Boolean);

    const toRemove = allMilestoneIds.filter((id) => id !== targetRoleId && member.roles.cache.has(id));
    if (toRemove.length > 0) {
      await member.roles.remove(toRemove, 'Level milestone update').catch(() => {});
    }

    if (targetRoleId && !member.roles.cache.has(targetRoleId)) {
      const role =
        guild.roles.cache.get(targetRoleId) ||
        (await guild.roles.fetch(targetRoleId).catch(() => null));
      if (role && role.position < botMember.roles.highest.position) {
        await member.roles.add(targetRoleId, `Reached Level ${level}`).catch(() => {});
      }
    }

    return currentMilestone;
  }

  async #runSessionActions(interaction, session) {
    const { client, guild } = interaction;
    const profileService = client.profileService;

    let targetIds = [session.targetId];
    if (session.isAll) {
      const members = await guild.members.fetch().catch(() => guild.members.cache);
      targetIds = [...members.values()].filter((m) => !m.user.bot).map((m) => m.id);
    }

    const results = [];
    for (const targetId of targetIds) {
      const perUserResults = await this.#runActionsForUser(client, guild, profileService, session, targetId);
      if (!session.isAll) {
        results.push(...perUserResults);
      }
    }

    if (session.isAll) {
      results.push(`Applied **${session.actions.length}** action(s) to **${targetIds.length}** server member(s).`);
    }
    return results;
  }

  async #runActionsForUser(client, guild, profileService, session, targetId) {
    const results = [];

    for (const act of session.actions) {
      const profile = await profileService.getOrCreateProfile(session.guildId, targetId);

      if (act.kind === 'give_money') {
        await profileService.addCurrency(session.guildId, targetId, act.amount, true);
        results.push(`Added ${formatAX(act.amount)} to wallet & net worth.`);
      } else if (act.kind === 'give_item') {
        await this.#db.collection('profiles').updateOne(
          { guildId: session.guildId, userId: targetId },
          {
            $inc: { [`inventory.${act.itemKey}`]: act.amount },
            $set: { updatedAt: new Date() },
          }
        );
        results.push(`Added **${act.amount}x \`${act.itemKey}\`** to inventory.`);
      } else if (act.kind === 'give_shares') {
        await this.#db.collection('profiles').updateOne(
          { guildId: session.guildId, userId: targetId },
          {
            $inc: { [`portfolio.${act.ticker}`]: act.amount },
            $set: { updatedAt: new Date() },
          }
        );
        results.push(`Added **${act.amount} shares** of **${act.ticker}** to portfolio.`);
      } else if (act.kind === 'give_xp') {
        let currentXp = profile.xp + act.amount;
        let currentLevel = profile.level;
        let leveledUp = false;

        while (currentLevel < MAX_LEVEL && currentXp >= xpRequiredForLevel(currentLevel)) {
          currentXp -= xpRequiredForLevel(currentLevel);
          currentLevel += 1;
          leveledUp = true;
        }

        await this.#db.collection('profiles').updateOne(
          { guildId: session.guildId, userId: targetId },
          { $set: { xp: currentXp, level: currentLevel, updatedAt: new Date() } }
        );

        if (leveledUp && !session.isAll) {
          const coinReward = currentLevel * 35;
          await profileService.addCurrency(session.guildId, targetId, coinReward, true);
          const statBoosts = await profileService.grantRandomLevelStats(session.guildId, targetId);
          const milestone = await this.#syncLevelMilestoneRole(guild, targetId, currentLevel);
          const targetMember = await guild.members.fetch(targetId).catch(() => null);

          const statLines = Object.entries(statBoosts)
            .map(([stat, val]) => `• **${stat.toUpperCase()}** \`+${val.toFixed(1)}\``)
            .join('\n');

          const lvlEmbed = new BaseEmbed({
            title: `${EMOJIS.level} LEVEL UP • ${targetMember?.displayName || session.targetTag}`,
            description: [
              `Congratulations <@${targetId}>! You advanced to **Level ${currentLevel}** (**${milestone?.title || 'Operator'}**).`,
              `**Level-Up Bonus:** ${formatAX(coinReward)}`,
              `**Stat Growth:**\n${statLines}`,
            ].join('\n\n'),
            color: 0x00e5a0,
            footer:
              currentLevel >= MAX_LEVEL
                ? 'Maximum Level Reached!'
                : `Next Level: ${xpRequiredForLevel(currentLevel).toLocaleString()} XP required`,
          }).build();

          const channel =
            guild.channels.cache.get(session.channelId) ||
            (await guild.channels.fetch(session.channelId).catch(() => null));

          if (channel?.isTextBased()) {
            await channel
              .send({
                content: `🎉 <@${targetId}> leveled up to **Level ${currentLevel}**!`,
                ...lvlEmbed,
                allowedMentions: { users: [targetId] },
              })
              .catch(() => {});
          }
        }

        results.push(`Added **+${act.amount.toLocaleString()} XP** (now \`Lv.${currentLevel}\`).`);
      } else if (act.kind === 'set_field') {
        if (STAT_KEYS.includes(act.field)) {
          const currentVal = Number(profile.stats?.[act.field] ?? 10.0);
          const delta = round1(act.value - currentVal);
          if (delta !== 0) {
            await profileService.adjustStats(
              session.guildId,
              targetId,
              { [act.field]: delta },
              'Operator Telemetry Sync'
            );
          }
          results.push(`Set **${act.field.toUpperCase()}** to \`${act.value.toFixed(1)}\` (telemetry updated).`);
        } else if (act.field === 'health' || act.field === 'stamina') {
          const currentVal = Number(profile[act.field] ?? 100);
          const delta = round1(act.value - currentVal);
          await profileService.modifyVitals(session.guildId, targetId, {
            healthDelta: act.field === 'health' ? delta : 0,
            staminaDelta: act.field === 'stamina' ? delta : 0,
            reason: 'Vitals Telemetry Update',
          });
          results.push(`Set **${act.field.toUpperCase()}** to \`${act.value}%\`.`);
        } else if (act.field === 'level') {
          await this.#db.collection('profiles').updateOne(
            { guildId: session.guildId, userId: targetId },
            { $set: { level: act.value, xp: 0, updatedAt: new Date() } }
          );
          await this.#syncLevelMilestoneRole(guild, targetId, act.value);
          results.push(`Set **LEVEL** to \`Lv.${act.value}\` and synced milestone role.`);
        } else if (act.field === 'wallet') {
          await this.#db.collection('profiles').updateOne(
            { guildId: session.guildId, userId: targetId },
            { $set: { wallet: act.value, updatedAt: new Date() } }
          );
          results.push(`Set **WALLET** to ${formatAX(act.value)}.`);
        }
      }
    }

    return results;
  }
}