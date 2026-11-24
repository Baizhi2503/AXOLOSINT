import 'dotenv/config';
import { ActivityType, Client, Events, GatewayIntentBits } from 'discord.js';
import { ModuleManager } from './module.js';
import { CommandManager } from './command.js';

class AxolosBot {
  #client;
  #moduleManager;
  #commandManager;

  constructor() {
    this.#client = new Client({
      intents: [GatewayIntentBits.Guilds],
    });

    this.#moduleManager = new ModuleManager();
    this.#commandManager = new CommandManager(
      process.env.DISCORD_TOKEN,
      process.env.CLIENT_ID,
      process.env.GUILD_ID
    );
  }

  async start() {
    await this.#moduleManager.loadAll();
    const commands = this.#moduleManager.getAllCommands();
    this.#commandManager.registerMany(commands);

    await this.#commandManager.deployToDiscord();

    this.#client.once(Events.ClientReady, (readyClient) => {
      readyClient.user.setPresence({
        activities: [
          {
            type: ActivityType.Custom,
            state: 'Playing with my career',
            name: 'Custom',
          },
        ],
        status: 'online',
      });

      console.log(`[Core] Online as ${readyClient.user.tag}`);
    });

    this.#client.on(Events.InteractionCreate, (interaction) =>
      this.#commandManager.handleInteraction(interaction)
    );

    await this.#client.login(process.env.DISCORD_TOKEN);
  }
}

const bot = new AxolosBot();
bot.start();