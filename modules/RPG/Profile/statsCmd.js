import {
  ActionRowBuilder,
  MessageFlags,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
} from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';

const CATEGORIES = {
  average: { label: 'Cumulative Average (All 5 Stats)', emoji: '🏆', color: 0xff4f9e },
  anger: { label: 'Anger', emoji: '🔥', color: 0xff3b30 },
  kindness: { label: 'Kindness', emoji: '💖', color: 0xff69b4 },
  charm: { label: 'Charm', emoji: '✨', color: 0x9b59b6 },
  intellect: { label: 'Intellect', emoji: '🧠', color: 0x33c6ff },
  joy: { label: 'Joy', emoji: '☀️', color: 0xf1c40f },
};

const MEDALS = ['🥇', '🥈', '🥉'];

export class StatsCommand {
  #profileService;

  constructor(profileService) {
    this.#profileService = profileService;
    this.cooldown = 5;

    this.data = new SlashCommandBuilder()
      .setName('stats')
      .setDescription('View AXOLOSINT operator stat rankings')
      .addSubcommand((sub) =>
        sub
          .setName('leaderboard')
          .setDescription('View the Top 10 operators by cumulative average or individual stat')
          .addStringOption((opt) =>
            opt
              .setName('category')
              .setDescription('Stat category to rank (defaults to Cumulative Average)')
              .addChoices(
                { name: '🏆 Cumulative Average (All 5)', value: 'average' },
                { name: '🔥 Anger', value: 'anger' },
                { name: '💖 Kindness', value: 'kindness' },
                { name: '✨ Charm', value: 'charm' },
                { name: '🧠 Intellect', value: 'intellect' },
                { name: '☀️ Joy', value: 'joy' }
              )
          )
      );
  }

  #buildCategoryMenu(ownerUserId, activeCategory) {
    const select = new StringSelectMenuBuilder()
      .setCustomId(`stats:lb:${ownerUserId}`)
      .setPlaceholder('Switch Leaderboard Category...')
      .addOptions(
        Object.entries(CATEGORIES).map(([key, meta]) => ({
          label: meta.label,
          value: key,
          emoji: meta.emoji,
          default: key === activeCategory,
        }))
      );

    return [new ActionRowBuilder().addComponents(select)];
  }

  async #renderLeaderboard(guild, viewerId, category) {
    const meta = CATEGORIES[category] || CATEGORIES.average;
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
          const scoreVal =
            category === 'average'
              ? `**${entry.averageScore.toFixed(1)}** avg`
              : `**${entry.stats?.[category] ?? 10}** / 100`;

          return `${rankBadge} ${agentTag} <@${entry.userId}> — ${meta.emoji} ${scoreVal}`;
        })
      : ['*No operator telemetry recorded yet. Start chatting to populate the rankings!*'];

    const callerScoreText =
      category === 'average'
        ? `${callerRank.score.toFixed(1)} avg`
        : `${callerRank.score} / 100`;

    return new BaseEmbed({
      title: `${meta.emoji} AXOLOSINT Leaderboard • ${meta.label}`,
      description: lines.join('\n'),
      color: meta.color,
      footer: `Your Rank: #${callerRank.rank} (${callerScoreText}) • Updates every 30s`,
    }).build();
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Leaderboards can only be viewed inside the server.',
        flags: MessageFlags.Ephemeral,
      });
    }

    const sub = interaction.options.getSubcommand();
    if (sub !== 'leaderboard') return;

    await interaction.deferReply();
    await this.#profileService.flushWrites();

    const category = interaction.options.getString('category') || 'average';
    const embedBuilt = await this.#renderLeaderboard(
      interaction.guild,
      interaction.user.id,
      category
    );

    await interaction.editReply({
      ...embedBuilt,
      components: this.#buildCategoryMenu(interaction.user.id, category),
      allowedMentions: { users: [] },
    });
  }

  async handleSelectMenu(interaction) {
    const [, action, ownerUserId] = interaction.customId.split(':');
    if (action !== 'lb') return;

    if (interaction.user.id !== ownerUserId) {
      return interaction.reply({
        content: 'Run `/stats leaderboard` yourself to switch categories!',
        flags: MessageFlags.Ephemeral,
      });
    }

    const chosenCategory = interaction.values[0];
    const embedBuilt = await this.#renderLeaderboard(
      interaction.guild,
      interaction.user.id,
      chosenCategory
    );

    await interaction.update({
      ...embedBuilt,
      components: this.#buildCategoryMenu(ownerUserId, chosenCategory),
      allowedMentions: { users: [] },
    });
  }
}