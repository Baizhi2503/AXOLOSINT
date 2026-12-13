import { MessageFlags } from 'discord.js';

export async function ensureModerator(interaction) {
  if (!interaction.inGuild()) {
    await interaction.reply({
      content: 'This command can only be used inside the server.',
      flags: MessageFlags.Ephemeral,
    });
    return false;
  }

  const modRoleId = process.env.MODERATOR_ROLE_ID?.trim();
  if (!modRoleId) {
    await interaction.reply({
      content: 'Configuration error: `MODERATOR_ROLE_ID` is not set in `.env`.',
      flags: MessageFlags.Ephemeral,
    });
    return false;
  }

  if (!interaction.member.roles.cache.has(modRoleId)) {
    await interaction.reply({
      content: 'You do not have permission to use this command.',
      flags: MessageFlags.Ephemeral,
    });
    return false;
  }

  return true;
}

export async function ensureStaff(interaction) {
  if (!interaction.inGuild()) {
    await interaction.reply({
      content: 'This command can only be used inside the server.',
      flags: MessageFlags.Ephemeral,
    });
    return false;
  }

  const modRoleId = process.env.MODERATOR_ROLE_ID?.trim();
  const adminRoleId = process.env.ADMIN_ROLE_ID?.trim();
  if (!modRoleId && !adminRoleId) {
    await interaction.reply({
      content: 'Configuration error: `MODERATOR_ROLE_ID` / `ADMIN_ROLE_ID` is not set in `.env`.',
      flags: MessageFlags.Ephemeral,
    });
    return false;
  }

  const hasMod = modRoleId && interaction.member.roles.cache.has(modRoleId);
  const hasAdmin = adminRoleId && interaction.member.roles.cache.has(adminRoleId);
  if (!hasMod && !hasAdmin) {
    await interaction.reply({
      content: 'You do not have permission to use this command.',
      flags: MessageFlags.Ephemeral,
    });
    return false;
  }

  return true;
}