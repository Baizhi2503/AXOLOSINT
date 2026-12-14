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

export class CustomRoleCommand {
  #db;

  constructor(db) {
    this.#db = db;
    this.cooldown = 5;

    this.data = new SlashCommandBuilder()
      .setName('custom')
      .setDescription('Custom server booster perks')
      .addSubcommand((sub) =>
        sub
          .setName('role')
          .setDescription('Create and customize your personal booster role')
      );
  }

  #normalizeHex(input) {
    if (!input) return null;
    const cleaned = input.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
      const expanded = cleaned.split('').map((c) => c + c).join('');
      return `#${expanded.toLowerCase()}`;
    }
    if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
      return `#${cleaned.toLowerCase()}`;
    }
    return null;
  }

  #hasBoosterRole(member) {
    const boosterRoleId = process.env.SERVER_BOOSTER_ROLE_ID?.trim();
    return Boolean(boosterRoleId && member?.roles?.cache?.has(boosterRoleId));
  }

  #buildDashboard(role, userId) {
    const hexColor = role.hexColor || '#99aab5';
    const embedBuilt = new BaseEmbed({
      title: '🎨 Booster Custom Role Dashboard',
      description: [
        `**Role:** <@&${role.id}> (\`${role.name}\`)`,
        `**Color:** \`${hexColor}\``,
        `**Position:** \`#${role.position}\``,
      ].join('\n'),
      color: role.color || 0xff4f9e,
      footer: 'AXOLOSINT • Server Booster Perk',
    }).build();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`custom:edit:${userId}`)
        .setLabel('Edit Name & Color')
        .setEmoji('✏️')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`custom:delete:${userId}`)
        .setLabel('Delete Role')
        .setEmoji('🗑️')
        .setStyle(ButtonStyle.Danger)
    );

    return { ...embedBuilt, components: [row] };
  }

  async #getOrCreateCustomRole(guild, member) {
    const col = this.#db.collection('custom_roles');
    const existingDoc = await col.findOne({ guildId: guild.id, userId: member.id });

    if (existingDoc?.roleId) {
      const existingRole =
        guild.roles.cache.get(existingDoc.roleId) ||
        (await guild.roles.fetch(existingDoc.roleId).catch(() => null));
      if (existingRole) {
        if (!member.roles.cache.has(existingRole.id)) {
          await member.roles.add(existingRole.id, 'Booster custom role sync').catch(() => {});
        }
        return existingRole;
      }
    }

    const adminRoleId = process.env.ADMIN_ROLE_ID?.trim();
    const adminRole = adminRoleId
      ? guild.roles.cache.get(adminRoleId) || (await guild.roles.fetch(adminRoleId).catch(() => null))
      : null;

    const botTopPos = guild.members.me?.roles?.highest?.position ?? 1;
    const targetPos = adminRole
      ? Math.max(1, Math.min(adminRole.position - 1, botTopPos - 1))
      : Math.max(1, botTopPos - 1);

    const role = await guild.roles.create({
      name: `${member.user.username}'s Role`.slice(0, 32),
      color: '#ff4f9e',
      position: targetPos,
      reason: `Custom booster role created for ${member.user.tag}`,
    });

    await member.roles.add(role.id, 'Assigned custom booster role').catch(() => {});
    await col.updateOne(
      { guildId: guild.id, userId: member.id },
      { $set: { roleId: role.id, updatedAt: new Date() } },
      { upsert: true }
    );

    return role;
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'This command can only be used inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!this.#hasBoosterRole(interaction.member)) {
      return interaction.reply({
        content: '❌ Only members with the **Server Booster** role (`SERVER_BOOSTER_ROLE_ID`) can use `/custom role`.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const role = await this.#getOrCreateCustomRole(interaction.guild, interaction.member);
      await interaction.editReply(this.#buildDashboard(role, interaction.user.id));
    } catch (err) {
      console.error('[CustomRole] Failed creating/loading custom role:', err);
      await interaction.editReply({
        content: `❌ Failed to set up your custom role: ${err.message}`,
      });
    }
  }

  async handleButton(interaction) {
    const [, action, ownerId] = interaction.customId.split(':');
    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'Run `/custom role` yourself to manage your own booster role.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!this.#hasBoosterRole(interaction.member)) {
      return interaction.reply({
        content: '❌ You no longer have the Server Booster role.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (action === 'edit') {
      const doc = await this.#db
        .collection('custom_roles')
        .findOne({ guildId: interaction.guild.id, userId: ownerId });
      const role = doc?.roleId
        ? interaction.guild.roles.cache.get(doc.roleId) ||
          (await interaction.guild.roles.fetch(doc.roleId).catch(() => null))
        : null;

      const modal = new ModalBuilder()
        .setCustomId(`custom:modal:${ownerId}`)
        .setTitle('Customize Your Booster Role');

      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('role_name')
            .setLabel('Role Name (1–32 characters)')
            .setStyle(TextInputStyle.Short)
            .setMaxLength(32)
            .setValue(role?.name || '')
            .setRequired(true)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('role_color')
            .setLabel('Hex Color (e.g. #ff4f9e)')
            .setStyle(TextInputStyle.Short)
            .setMaxLength(7)
            .setValue(role?.hexColor || '#ff4f9e')
            .setRequired(true)
        )
      );

      return interaction.showModal(modal);
    }

    if (action === 'delete') {
      await interaction.deferUpdate();
      const doc = await this.#db
        .collection('custom_roles')
        .findOneAndDelete({ guildId: interaction.guild.id, userId: ownerId });
      const deleted = doc && 'value' in doc ? doc.value : doc;

      if (deleted?.roleId) {
        const role =
          interaction.guild.roles.cache.get(deleted.roleId) ||
          (await interaction.guild.roles.fetch(deleted.roleId).catch(() => null));
        if (role) {
          await role.delete(`Deleted by booster ${interaction.user.tag}`).catch(() => {});
        }
      }

      return interaction.editReply({
        content: '🗑️ Your custom booster role has been deleted.',
        embeds: [],
        components: [],
      });
    }
  }

  async handleModal(interaction) {
    const [, , ownerId] = interaction.customId.split(':');
    if (interaction.user.id !== ownerId) {
      return interaction.reply({
        content: 'This modal does not belong to you.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const newName = interaction.fields.getTextInputValue('role_name').trim().slice(0, 32);
    const rawColor = interaction.fields.getTextInputValue('role_color');
    const validHex = this.#normalizeHex(rawColor);

    if (!newName) {
      return interaction.reply({
        content: '❌ Role name cannot be empty.',
        flags: MessageFlags.Ephemeral,
      });
    }

    if (!validHex) {
      return interaction.reply({
        content: `❌ \`${rawColor}\` is not a valid hex color. Use a format like \`#ff4f9e\`.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferUpdate();

    const role = await this.#getOrCreateCustomRole(interaction.guild, interaction.member);
    await role.edit({
      name: newName,
      color: validHex,
      reason: `Customized by booster ${interaction.user.tag}`,
    });

    await interaction.editReply(this.#buildDashboard(role, ownerId));
  }
}
