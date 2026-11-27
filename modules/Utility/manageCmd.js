import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { BaseEmbed } from '../../core/embed.js';

const PING_ROLES = {
  applicant_request: {
    label: 'Applicant Request',
    envKey: 'APPLICANT_REQUEST_ROLE_ID',
  },
  bot_updates: {
    label: 'Bot Updates',
    envKey: 'BOT_UPDATES_ROLE_ID',
  },
  notes: {
    label: 'Notes',
    envKey: 'NOTES_ROLE_ID',
  },
  memes: {
    label: 'Memes',
    envKey: 'MEMES_ROLE_ID',
  },
};

export class ManageCommand {
  constructor() {
    this.cooldown = 3;

    this.data = new SlashCommandBuilder()
      .setName('manage')
      .setDescription('Self-service member preferences and ping roles')
      .addSubcommandGroup((group) =>
        group
          .setName('ping')
          .setDescription('Toggle notification ping roles')
          .addSubcommand((sub) =>
            sub
              .setName('role')
              .setDescription('Add or remove a notification ping role for yourself')
              .addStringOption((opt) =>
                opt
                  .setName('role')
                  .setDescription('Select the ping role to toggle')
                  .setRequired(true)
                  .addChoices(
                    { name: 'Applicant Request', value: 'applicant_request' },
                    { name: 'Bot Updates', value: 'bot_updates' },
                    { name: 'Notes', value: 'notes' },
                    { name: 'Memes', value: 'memes' }
                  )
              )
          )
      );
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'This command can only be used inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const group = interaction.options.getSubcommandGroup();
    const subcommand = interaction.options.getSubcommand();
    if (group !== 'ping' || subcommand !== 'role') return;

    const choiceKey = interaction.options.getString('role', true);
    const roleMeta = PING_ROLES[choiceKey];
    const roleId = roleMeta ? process.env[roleMeta.envKey] : null;

    if (!roleId) {
      return interaction.reply({
        content: `Configuration error: \`${roleMeta?.envKey || 'ROLE_ID'}\` is not set in \`.env\`.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const { guild, member } = interaction;
      const targetRole =
        guild.roles.cache.get(roleId) ||
        (await guild.roles.fetch(roleId).catch(() => null));

      if (!targetRole) {
        return interaction.editReply({
          content: `Could not find the **${roleMeta.label}** role in this server.`,
        });
      }

      if (targetRole.position >= guild.members.me.roles.highest.position) {
        return interaction.editReply({
          content: `AXO cannot manage **${targetRole.name}** because it is above or equal to AXO's highest role.`,
        });
      }

      const hasRole = member.roles.cache.has(roleId);

      if (hasRole) {
        await member.roles.remove(roleId, 'Self-removed via /manage ping role');
        const embed = new BaseEmbed({
          title: 'Ping Role Removed',
          description: `Removed <@&${roleId}> from your profile. You will no longer be pinged for **${roleMeta.label}**.`,
          color: 0xff5a3c,
          footer: 'AXOLOSINT • Self-Service Roles',
        }).build();

        return interaction.editReply(embed);
      }

      await member.roles.add(roleId, 'Self-assigned via /manage ping role');
      const embed = new BaseEmbed({
        title: 'Ping Role Added',
        description: `Added <@&${roleId}> to your profile. You will now receive **${roleMeta.label}** notifications!`,
        color: 0x00e5a0,
        footer: 'AXOLOSINT • Self-Service Roles',
      }).build();

      return interaction.editReply(embed);
    } catch (err) {
      console.error('[Utility] Failed toggling ping role:', err);
      return interaction.editReply({
        content: `Failed to update role: ${err.message}`,
      });
    }
  }
}