import 'dotenv/config';
import { ActivityType, Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import { ModuleManager } from './module.js';
import { CommandManager } from './command.js';
import { DatabaseManager } from './database.js';
import { PolyglotBridge } from './bridge.js';

class AxolosBot {
  #client;
  #publicDbManager;
  #privateDbManager;
  #moduleManager;
  #commandManager;
  #bridge;

  constructor() {
    this.#client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.DirectMessages,
      ],
      partials: [Partials.Channel],
    });
    this.#publicDbManager = new DatabaseManager(process.env.MONGO_URI, 'axolosint', 'public');
    this.#privateDbManager = new DatabaseManager(process.env.MONGO_URI2, 'axolosint_private', 'private');
    this.#moduleManager = new ModuleManager();
    this.#bridge = new PolyglotBridge();
    this.#commandManager = new CommandManager(
      process.env.DISCORD_TOKEN,
      process.env.CLIENT_ID,
      process.env.GUILD_ID
    );
  }

  async start() {
    const publicDb = await this.#publicDbManager.connect();
    const privateDb = await this.#privateDbManager.connect();

    await this.#moduleManager.loadAll({ publicDb, privateDb }, this.#bridge);

    const commands = this.#moduleManager.getAllCommands();
    this.#commandManager.registerMany(commands);

    await this.#commandManager.deployToDiscord();

    this.#moduleManager.registerAllEvents(this.#client);

    this.#client.once(Events.ClientReady, (readyClient) => {
      readyClient.user.setPresence({
        activities: [
          {
            name: 'with my career',
            type: ActivityType.Playing,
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