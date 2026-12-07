import {
  ActionRowBuilder,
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
import { AttachmentBuilder } from 'discord.js';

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
    const [rotation, { profile, perks }] = await Promise.all([
      this.#marketService.getCurrentRotation(guildId),
      this.#profileService.getMemberPerks(guildId, userId),
    ]);

    const isHoardTaxed = perks.topRoleCount >= 5;
    const meta = CATEGORY_META[category] || CATEGORY_META.potions;
    const catItems = rotation.items
      .filter((i) => i.category === category)
      .map((i) => (isHoardTaxed ? { ...i, price: 999999 } : i));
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
        content: 'AXOSE and the Black Market are only accessible inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();
    const view = await this.#renderShop(interaction.guild.id, interaction.user.id, 'potions');
    return interaction.editReply(view);
  }

  async handleSelectMenu(interaction) {
    const [, action, ownerId, currentCat] = interaction.customId.split(':');
    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'Run `/market shop` yourself to browse and buy items!',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferUpdate();

    if (action === 'cat') {
      const chosenCat = interaction.values[0];
      const view = await this.#renderShop(interaction.guild.id, ownerId, chosenCat);
      await interaction.editReply(view);
      return;
    }

    if (action === 'buy') {
      const itemId = interaction.values[0];
      const res = await this.#marketService.buyItem(interaction.guild.id, ownerId, itemId);

      if (!res.ok) {
        await interaction.followUp({
          content: `❌ ${res.reason}`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const updatedView = await this.#renderShop(interaction.guild.id, ownerId, currentCat || 'potions');
      await interaction.editReply(updatedView);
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
      .setDescription('View your items and active buffs, and use or deploy items directly');
  }

  async #renderInventory(guildId, userId, username) {
    const profile = await this.#profileService.getOrCreateProfile(guildId, userId);
    const invEntries = Object.entries(profile.inventory || {}).filter(([, qty]) => Number(qty) > 0);

    const invLines = invEntries.length
      ? invEntries.map(
          ([key, qty]) => `• **${this.#marketService.getItemDisplayName(key)}** (\`${key}\`) — **x${qty}**`
        )
      : ['*Your inventory is empty. Visit `/market shop` to buy potions, weapons, or mystery boxes.*'];

    const now = Date.now();
    const activeBuffs = (profile.activeBuffs || []).filter((b) => Number(b.expiresAt) > now);
    const buffLines = activeBuffs.length
      ? activeBuffs.map((b) => `• **${b.label}** — expires <t:${Math.floor(b.expiresAt / 1000)}:R>`)
      : ['*No active modifiers.*'];

    const embedBuilt = new BaseEmbed({
      title: `🎒 Operator Inventory • ${username}`,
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
      footer: 'Click Use Item below to drink potions, open crates, or deploy weapons',
    }).build();

    const components = [];
    if (invEntries.length > 0) {
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`inventory:use_btn:${userId}`)
          .setLabel('Use / Deploy Item')
          .setEmoji('⚡')
          .setStyle(ButtonStyle.Primary)
      );
      components.push(row);
    }

    return { ...embedBuilt, components };
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Inventory can only be viewed inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const view = await this.#renderInventory(
      interaction.guild.id,
      interaction.user.id,
      interaction.user.username
    );
    await interaction.editReply(view);
  }

  async handleButton(interaction) {
    const [, action, ownerId] = interaction.customId.split(':');
    if (action !== 'use_btn') return;

    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'Run `/inventory` yourself to use your items!',
        flags: MessageFlags.Ephemeral,
      });
    }

    const modal = new ModalBuilder()
      .setCustomId(`inventory:use_modal:${ownerId}`)
      .setTitle('Use or Deploy Inventory Item');

    const itemInput = new TextInputBuilder()
      .setCustomId('item_key')
      .setLabel('Item Key (from backticks in inventory)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('e.g. box_tier_1, mute_hammer, revolver')
      .setRequired(true);

    const targetInput = new TextInputBuilder()
      .setCustomId('target_user')
      .setLabel('Target User ID (weapons only)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Leave blank for potions & mystery boxes')
      .setRequired(false);

    const statInput = new TextInputBuilder()
      .setCustomId('target_stat')
      .setLabel('Stat Name (Stat Neutralizer only)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('anger, kindness, charm, intellect, or joy')
      .setRequired(false);

    modal.addComponents(
      new ActionRowBuilder().addComponents(itemInput),
      new ActionRowBuilder().addComponents(targetInput),
      new ActionRowBuilder().addComponents(statInput)
    );

    await interaction.showModal(modal);
  }

  async handleModal(interaction) {
    const [, , ownerId] = interaction.customId.split(':');
    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'This inventory prompt does not belong to you.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const rawItem = interaction.fields.getTextInputValue('item_key').trim().toLowerCase();
    const rawTarget = interaction.fields.getTextInputValue('target_user').trim();
    const statChoice = interaction.fields.getTextInputValue('target_stat').trim().toLowerCase();
    const guildId = interaction.guild.id;

    if (rawItem.startsWith('box_tier_')) {
      await interaction.deferReply();
      const res = await this.#marketService.openMysteryBox(guildId, ownerId, rawItem);
      if (!res.ok) return interaction.editReply({ content: `❌ ${res.reason}` });
      return interaction.editReply({
        content: `🎉 <@${ownerId}> opened **${res.boxName}** and received:\n${res.rewards.join('\n')}`,
      });
    }

    if (rawItem.startsWith('potion_')) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await this.#marketService.consumePotion(guildId, ownerId, rawItem);
      if (!res.ok) return interaction.editReply({ content: `❌ ${res.reason}` });
      return interaction.editReply({ content: res.summary });
    }

    const cleanWeapon = rawItem.replace(/^weapon_/, '');
    if (cleanWeapon === 'revive_token') {
      return interaction.reply({
        content: '🕊️ Use `/revive` or the button in your Death DM when you are a Ghost!',
        flags: MessageFlags.Ephemeral,
      });
    }

    const targetMatch = rawTarget.match(/^(?:<@!?)?(\d{17,20})>?$/);
    if (!targetMatch) {
      return interaction.reply({
        content: '❌ Enter a valid Discord User ID for the weapon target!',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();
    const res = await this.#marketService.useWeapon(
      interaction.client,
      guildId,
      ownerId,
      targetMatch[1],
      cleanWeapon,
      statChoice
    );

    if (!res.ok) return interaction.editReply({ content: `❌ ${res.reason}` });
    await interaction.editReply({
      content: res.publicMsg,
      allowedMentions: { users: [ownerId, targetMatch[1]] },
    });
  }
}
