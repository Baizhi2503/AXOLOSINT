import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';
import { EMOJIS } from '../../../core/emojis.js';
import { LEVEL_MILESTONES, MAX_LEVEL, getMilestoneForLevel, xpRequiredForLevel } from './levelConfig.js';

export class LevelCommand {
  #profileService;

  constructor(profileService) {
    this.#profileService = profileService;
    this.cooldown = 4;

    this.data = new SlashCommandBuilder()
      .setName('level')
      .setDescription('Check your level progress, XP bar, and milestone ranks')
      .addUserOption((opt) =>
        opt.setName('user').setDescription('Operator to inspect (defaults to you)')
      );
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Levels can only be checked inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();
    const targetUser = interaction.options.getUser('user') || interaction.user;
    const profile = await this.#profileService.getOrCreateProfile(interaction.guild.id, targetUser.id);

    const needed = xpRequiredForLevel(profile.level);
    const pct = profile.level >= MAX_LEVEL ? 100 : Math.min(100, Math.round((profile.xp / needed) * 100));
    const filled = Math.round(pct / 10);
    const bar = `${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)} \`${pct}%\``;

    const currentRank = getMilestoneForLevel(profile.level);
    const nextMilestone = LEVEL_MILESTONES.find((m) => m.level > profile.level);

    const embed = new BaseEmbed({
      title: `${EMOJIS.level} Level & Clearance • ${targetUser.username}`,
      description: [
        `**Current Level:** \`Lv.${profile.level}\` (**${currentRank.title}**)`,
        `**XP Progress:** ${bar} (\`${profile.xp.toLocaleString()} / ${needed === Infinity ? 'MAX' : needed.toLocaleString()} XP\`)`,
        nextMilestone
          ? `**Next Milestone:** \`Lv.${nextMilestone.level}\` — **${nextMilestone.title}**`
          : `**Status:** Maximum Cyber Clearance Reached!`,
      ].join('\n\n'),
      color: 0x33c6ff,
      footer: 'AXOLOSINT • Progressive Leveling Engine',
    }).build();

    await interaction.editReply(embed);
  }
}