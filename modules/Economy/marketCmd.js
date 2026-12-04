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
      : ['*Your inventory is empty. Visit `/market` to buy potions, weapons, or mystery boxes.*'];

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
      .setLabel('Item Key (shown in backticks in your inventory)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('e.g. box_tier_1, mute_hammer, revolver, potion_chat_xp_2_0')
      .setRequired(true);

    const targetInput = new TextInputBuilder()
      .setCustomId('target_user')
      .setLabel('Target User ID (only needed for weapons)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Leave blank for potions & mystery boxes')
      .setRequired(false);

    const statInput = new TextInputBuilder()
      .setCustomId('target_stat')
      .setLabel('Stat Name (only for Stat Neutralizer)')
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