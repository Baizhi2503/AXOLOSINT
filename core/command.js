import { Collection, REST, Routes } from 'discord.js';

export class CommandManager {
  #commands = new Collection();
  #token;
  #clientId;
  #guildId;

  constructor(token, clientId, guildId = null) {
    this.#token = token;
    this.#clientId = clientId;
    this.#guildId = guildId;
  }

  registerMany(commandInstances) {
    for (const cmd of commandInstances) {
      this.#commands.set(cmd.data.name, cmd);
    }
  }

  async deployToDiscord() {
    const rest = new REST({ version: '10' }).setToken(this.#token);
    const payload = this.#commands.map((cmd) => cmd.data.toJSON());

    const route = this.#guildId
      ? Routes.applicationGuildCommands(this.#clientId, this.#guildId)
      : Routes.applicationCommands(this.#clientId);

    const scopeLabel = this.#guildId ? `guild (${this.#guildId})` : 'global';
    console.log(`[CommandManager] Syncing ${payload.length} ${scopeLabel} command(s)...`);

    await rest.put(route, { body: payload });
    console.log('[CommandManager] Slash commands synced.');
  }

  async handleInteraction(interaction) {
    try {
      if (interaction.isChatInputCommand()) {
        const command = this.#commands.get(interaction.commandName);
        if (command) await command.execute(interaction);
        return;
      }

      if (interaction.isModalSubmit()) {
        const [commandName] = interaction.customId.split(':');
        const command = this.#commands.get(commandName);
        if (command && typeof command.handleModal === 'function') {
          await command.handleModal(interaction);
        }
      }
    } catch (err) {
      console.error('[CommandManager] Interaction error:', err);
      const errorMsg = { content: 'An error occurred processing this interaction.', ephemeral: true };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(errorMsg);
      } else {
        await interaction.reply(errorMsg);
      }
    }
  }
}