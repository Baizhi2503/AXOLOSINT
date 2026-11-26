import 'dotenv/config';
import { ActivityType, Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import { ModuleManager } from './module.js';
import { CommandManager } from './command.js';
import { DatabaseManager } from './database.js';
import { PolyglotBridge } from './bridge.js';

class AxolosBot {
  #client;
  #dbManager;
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
    this.#dbManager = new DatabaseManager(process.env.MONGO_URI);
    this.#moduleManager = new ModuleManager();
    this.#bridge = new PolyglotBridge();
    this.#commandManager = new CommandManager(
      process.env.DISCORD_TOKEN,
      process.env.CLIENT_ID,
      process.env.GUILD_ID
    );
  }

  async start() {
    const db = await this.#dbManager.connect();
    await this.#moduleManager.loadAll(db, this.#bridge);

    const commands = this.#moduleManager.getAllCommands();
    this.#commandManager.registerMany(commands);

    await this.#commandManager.deployToDiscord();

    this.#moduleManager.registerAllEvents(this.#client);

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