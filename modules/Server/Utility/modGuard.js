import { MessageFlags } from 'discord.js';

export async function ensureModerator(interaction) {
  if (!interaction.inGuild()) {
    await interaction.reply({
      content: 'This command can only be used inside the server.',
      flags: MessageFlags.Ephemeral,
    });
    return false;
  }

  const modRoleId = process.env.MODERATOR_ROLE_ID;
  if (!modRoleId) {
    await interaction.reply({
      content: 'Configuration error: `MODERATOR_ROLE_ID` is not set in `.env`.',
      flags: MessageFlags.Ephemeral,
    });
    return false;
  }

  if (!interaction.member.roles.cache.has(modRoleId)) {
    await interaction.reply({
      content: 'You do not have permission to use utility commands.',
      flags: MessageFlags.Ephemeral,
    });
    return false;
  }

  return true;
}