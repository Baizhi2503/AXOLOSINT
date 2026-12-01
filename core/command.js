import { Collection, MessageFlags, REST, Routes } from 'discord.js';

export class CommandManager {
  #commands = new Collection();
  #cooldowns = new Map();
  #inFlightKeys = new Set();
  #defaultCooldownSeconds;
  #token;
  #clientId;
  #guildId;

  constructor(token, clientId, guildId = null, defaultCooldownSeconds = 3) {
    this.#token = token;
    this.#clientId = clientId;
    this.#guildId = guildId;
    this.#defaultCooldownSeconds = defaultCooldownSeconds;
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

  #getRemainingCooldown(command, userId) {
    const cooldownSeconds = command.cooldown ?? this.#defaultCooldownSeconds;
    if (cooldownSeconds <= 0) return 0;

    if (!this.#cooldowns.has(command.data.name)) {
      this.#cooldowns.set(command.data.name, new Map());
    }

    const now = Date.now();
    const timestamps = this.#cooldowns.get(command.data.name);
    const cooldownMs = cooldownSeconds * 1000;

    if (timestamps.has(userId)) {
      const expirationTime = timestamps.get(userId) + cooldownMs;
      if (now < expirationTime) {
        return Math.ceil((expirationTime - now) / 1000);
      }
    }

    timestamps.set(userId, now);
    setTimeout(() => timestamps.delete(userId), cooldownMs);
    return 0;
  }

  async handleInteraction(interaction) {
    const actionKey = interaction.customId || interaction.commandName || interaction.id;
    const lockKey = `${interaction.user.id}:${actionKey}`;

    if (this.#inFlightKeys.has(lockKey)) {
      if (!interaction.replied && !interaction.deferred) {
        await interaction
          .reply({
            content: '⏳ Already processing your previous request—hang tight.',
            flags: MessageFlags.Ephemeral,
          })
          .catch(() => {});
      }
      return;
    }

    this.#inFlightKeys.add(lockKey);

    try {
      if (interaction.isChatInputCommand() || interaction.isMessageContextMenuCommand()) {
        const command = this.#commands.get(interaction.commandName);
        if (!command) return;

        const remaining = this.#getRemainingCooldown(command, interaction.user.id);
        if (remaining > 0) {
          await interaction.reply({
            content: `⏳ Cooldown active — please wait **${remaining}s** before using \`/${command.data.name}\` again.`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        await command.execute(interaction);
        return;
      }

      if (interaction.isStringSelectMenu()) {
        const [commandName] = interaction.customId.split(':');
        const command = this.#commands.get(commandName);
        if (command && typeof command.handleSelectMenu === 'function') {
          await command.handleSelectMenu(interaction);
        }
        return;
      }

      if (interaction.isButton()) {
        const [commandName] = interaction.customId.split(':');
        const command = this.#commands.get(commandName);
        if (command && typeof command.handleButton === 'function') {
          await command.handleButton(interaction);
        }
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
      if (err.code === 10062) return;

      try {
        const errorMsg = {
          content: 'An error occurred processing this interaction.',
          flags: MessageFlags.Ephemeral,
        };
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp(errorMsg);
        } else {
          await interaction.reply(errorMsg);
        }
      } catch {
      }
    } finally {
      this.#inFlightKeys.delete(lockKey);
    }
  }
}