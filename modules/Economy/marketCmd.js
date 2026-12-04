import {
  ActionRowBuilder,
  MessageFlags,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
} from 'discord.js';
import { BaseEmbed } from '../../core/embed.js';
import { EMOJIS, formatAX, formatAXPlain } from '../../core/emojis.js';
import { STAT_KEYS } from '../Profile/profileService.js';

const CATEGORY_META = {
  potions: { label: 'Potions & Elixirs', emoji: EMOJIS.potion, color: 0x00e5a0 },
  weapons: { label: 'Weapons & Cyber Gear', emoji: EMOJIS.weapon, color: 0xff5a3c },
  boxes: { label: 'Mystery Boxes (4 Tiers)', emoji: EMOJIS.box, color: 0xffb21f },
};

export class MarketCommand {
  #marketService;
  #profileService;

  constructor(marketService, profileService) {
    this.#marketService = marketService;
    this.#profileService = profileService;
    this.cooldown = 4;

    this.data = new SlashCommandBuilder()
      .setName('market')
      .setDescription('Browse the 6-hour rotating Black-Market Shop (Potions, Weapons, Mystery Boxes)');
  }

  async #renderShop(guildId, userId, category = 'potions') {
    const [rotation, profile] = await Promise.all([
      this.#marketService.getCurrentRotation(guildId),
      this.#profileService.getOrCreateProfile(guildId, userId),
    ]);

    const meta = CATEGORY_META[category] || CATEGORY_META.potions;
    const catItems = rotation.items.filter((i) => i.category === category);
    const resetUnix = Math.floor(Number(rotation.expiresAt) / 1000);

    const lines = catItems.map((item) => {
      const stockBadge = item.stockLeft > 0 ? `Stock: \`${item.stockLeft}/${item.maxStock}\`` : '**SOLD OUT**';
      return `${item.name} — **${formatAXPlain(item.price)}** (${stockBadge})\n> *${item.description}*`;
    });

    const embedBuilt = new BaseEmbed({
      title: `${meta.emoji} AXOLOSINT Black Market • ${meta.label}`,
      description: [
        `**Your Wallet:** ${formatAX(profile.wallet)}  •  **Next Rotation:** <t:${resetUnix}:R>`,
        '',
        ...lines,
      ].join('\n'),
      color: meta.color,
      footer: '4 limited-stock items per category • Refreshes every 6 hours',
    }).build();

    const catSelect = new StringSelectMenuBuilder()
      .setCustomId(`market:cat:${userId}`)
      .setPlaceholder('Switch Shop Category...')
      .addOptions(
        Object.entries(CATEGORY_META).map(([key, c]) => ({
          label: c.label,
          value: key,
          emoji: c.emoji,
          default: key === category,
        }))
      );

    const buyOptions = catItems
      .filter((i) => i.stockLeft > 0)
      .map((i) => ({
        label: `${i.name} (${formatAXPlain(i.price)})`.slice(0, 100),
        description: `${i.stockLeft} left • ${i.description}`.slice(0, 100),
        value: i.id,
      }));

    const rows = [new ActionRowBuilder().addComponents(catSelect)];

    if (buyOptions.length > 0) {
      const buySelect = new StringSelectMenuBuilder()
        .setCustomId(`market:buy:${userId}:${category}`)
        .setPlaceholder('Purchase an item from this shelf...')
        .addOptions(buyOptions);
      rows.push(new ActionRowBuilder().addComponents(buySelect));
    }

    return { ...embedBuilt, components: rows };
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'The Black Market is only accessible inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();
    const view = await this.#renderShop(interaction.guild.id, interaction.user.id, 'potions');
    await interaction.editReply(view);
  }

  async handleSelectMenu(interaction) {
    const [, action, ownerId, currentCat] = interaction.customId.split(':');
    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'Run `/market` yourself to browse and buy items!',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (action === 'cat') {
      const chosenCat = interaction.values[0];
      const view = await this.#renderShop(interaction.guild.id, ownerId, chosenCat);
      await interaction.update(view);
      return;
    }

    if (action === 'buy') {
      const itemId = interaction.values[0];
      const res = await this.#marketService.buyItem(interaction.guild.id, ownerId, itemId);

      if (!res.ok) {
        return interaction.reply({
          content: `❌ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
      }

      const updatedView = await this.#renderShop(interaction.guild.id, ownerId, currentCat || 'potions');
      await interaction.update(updatedView);
      await interaction.followUp({
        content: `✅ Purchased **1x ${res.item.name}** for **${formatAXPlain(res.item.price)}**! Use \`/inventory\` to activate or deploy it.`,
        flags: MessageFlags.Ephemeral,
      });
    }
  }
}

export class InventoryCommand {
  #marketService;
  #profileService;

  constructor(marketService, profileService) {
    this.#marketService = marketService;
    this.#profileService = profileService;
    this.cooldown = 3;

    this.data = new SlashCommandBuilder()
      .setName('inventory')
      .setDescription('View your items, drink potions, open mystery boxes, or deploy weapons')
      .addSubcommand((sub) =>
        sub.setName('view').setDescription('Inspect your owned potions, weapons, boxes, and active buffs')
      )
      .addSubcommand((sub) =>
        sub
          .setName('use')
          .setDescription('Use a weapon, potion, or mystery box from your inventory')
          .addStringOption((opt) =>
            opt
              .setName('item')
              .setDescription('Item key or name (e.g. mute_hammer, revolver, stat_neutralizer, box_tier_1)')
              .setRequired(true)
          )
          .addUserOption((opt) =>
            opt.setName('target').setDescription('Target member (required when using a weapon)')
          )
          .addStringOption((opt) =>
            opt
              .setName('stat')
              .setDescription('Stat to drain when using Stat Neutralizer')
              .addChoices(...STAT_KEYS.map((s) => ({ name: s.toUpperCase(), value: s })))
          )
      );
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Inventory commands can only be run inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;
    const userId = interaction.user.id;

    if (sub === 'view') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const profile = await this.#profileService.getOrCreateProfile(guildId, userId);

      const invEntries = Object.entries(profile.inventory || {}).filter(([, qty]) => Number(qty) > 0);
      const invLines = invEntries.length
        ? invEntries.map(
            ([key, qty]) => `• **${this.#marketService.getItemDisplayName(key)}** (\`${key}\`) — **x${qty}**`
          )
        : ['*Your inventory is empty. Visit `/market` to buy potions, weapons, or mystery boxes.*'];

      const now = Date.now();
      const activeBuffs = (profile.activeBuffs || []).filter((b) => Number(b.expiresAt) > now);
      const buffLines = activeBuffs.length
        ? activeBuffs.map((b) => `• **${b.label}** — expires <t:${Math.floor(b.expiresAt / 1000)}:R>`)
        : ['*No active modifiers.*'];

      const embed = new BaseEmbed({
        title: `🎒 Operator Inventory • ${interaction.user.username}`,
        description: [
          `**Wallet:** ${formatAX(profile.wallet)}`,
          '',
          '**Stored Items:**',
          ...invLines,
          '',
          '**Active Modifiers:**',
          ...buffLines,
        ].join('\n'),
        color: 0xff4f9e,
        footer: 'Use /inventory use item:<key> [target:@user] to deploy',
      }).build();

      await interaction.editReply(embed);
      return;
    }

    if (sub === 'use') {
      const rawItem = interaction.options.getString('item', true).trim().toLowerCase();
      const targetUser = interaction.options.getUser('target');
      const statChoice = interaction.options.getString('stat');

      await interaction.deferReply();

      if (rawItem.startsWith('box_tier_')) {
        const res = await this.#marketService.openMysteryBox(guildId, userId, rawItem);
        if (!res.ok) {
          return interaction.editReply({ content: `❌ ${res.reason}` });
        }
        return interaction.editReply({
          content: `🎉 <@${userId}> opened **${res.boxName}** and received:\n${res.rewards.join('\n')}`,
        });
      }

      if (rawItem.startsWith('potion_')) {
        const res = await this.#marketService.consumePotion(guildId, userId, rawItem);
        if (!res.ok) {
          return interaction.editReply({ content: `❌ ${res.reason}` });
        }
        return interaction.editReply({ content: res.summary });
      }

      const cleanWeapon = rawItem.replace(/^weapon_/, '');
      if (cleanWeapon === 'revive_token') {
        return interaction.editReply({
          content: '🕊️ Use `/revive` or the button in your Death DM when you are a Ghost!',
        });
      }

      if (!targetUser) {
        return interaction.editReply({
          content: '❌ You must specify a `target` user when deploying a weapon!',
        });
      }

      const res = await this.#marketService.useWeapon(
        interaction.client,
        guildId,
        userId,
        targetUser.id,
        cleanWeapon,
        statChoice
      );

      if (!res.ok) {
        return interaction.editReply({ content: `❌ ${res.reason}` });
      }

      await interaction.editReply({
        content: res.publicMsg,
        allowedMentions: { users: [userId, targetUser.id] },
      });
    }
  }
}