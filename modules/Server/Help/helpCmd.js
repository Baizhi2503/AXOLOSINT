import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export class HelpCommand {
  #helpDict;

  constructor(helpDataPath = path.join(__dirname, 'helpData.json')) {
    this.#helpDict = JSON.parse(fs.readFileSync(helpDataPath, 'utf-8'));

    const commandChoices = Object.keys(this.#helpDict).map((key) => ({
      name: `/${key}`,
      value: key,
    }));

    this.data = new SlashCommandBuilder()
      .setName('bothelp')
      .setDescription('View interactive tutorials and syntax guides for bot commands')
      .addStringOption((opt) =>
        opt
          .setName('command')
          .setDescription('Select a command to inspect (leave empty for overview)')
          .addChoices(...commandChoices)
      );
  }

  async execute(interaction) {
    const selected = interaction.options.getString('command');

    // If no specific command was selected, show a directory of all documented commands
    if (!selected) {
      const overviewEmbed = new BaseEmbed({
        title: '📚 AXOLOSINT — Command Directory',
        description: 'Select a specific command with `/bothelp command:<name>` to view its full tutorial, visual layout, and parameter guide.',
        color: 0x33c6ff,
      });

      for (const [cmdName, info] of Object.entries(this.#helpDict)) {
        overviewEmbed.addField(`/${cmdName}`, info.description);
      }

      await interaction.reply(overviewEmbed.build());
      return;
    }

    const entry = this.#helpDict[selected];
    if (!entry) {
      await interaction.reply({
        content: `No documentation found for \`/${selected}\`.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const embedBuilder = new BaseEmbed({
      title: entry.title,
      description: `${entry.description}\n\n**Syntax:**\n\`\`\`\n${entry.syntax}\n\`\`\``,
      color: entry.color || BaseEmbed.DEFAULT_COLOR,
    });

    if (Array.isArray(entry.fields)) {
      embedBuilder.addFields(entry.fields);
    }

    if (entry.image) {
      embedBuilder.attachLocalImage(entry.image);
    }

    await interaction.reply(embedBuilder.build());
  }
}