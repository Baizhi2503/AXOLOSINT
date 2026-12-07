import 'dotenv/config';
import { ActivityType, Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import { ModuleManager } from './module.js';
import { CommandManager } from './command.js';
import { DatabaseManager } from './database.js';
import { PolyglotBridge } from './bridge.js';
import { StatLogger } from '../modules/RPG/Profile/statLogger.js';
import { ProfileService } from '../modules/RPG/Profile/profileService.js';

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
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.DirectMessages,
      ],
      partials: [Partials.Channel],
    });
    this.#dbManager = new DatabaseManager(process.env.MONGO_URI, 'axolosint');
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
    const statLogger = new StatLogger();
    const profileService = new ProfileService(db, statLogger);
    statLogger.attachClient(this.#client);
    profileService.attachClient(this.#client);
    this.#client.profileService = profileService;

    await this.#moduleManager.loadAll({ db, publicDb: db, profileService, statLogger }, this.#bridge);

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

    const shutdown = async () => {
      console.log('[Core] Shutting down gracefully...');
      await this.#moduleManager.shutdownAll().catch((err) => {
        console.error('[Core] Module shutdown failed:', err);
      });
      await profileService.flushWrites().catch(() => {});
      await statLogger.flush().catch(() => {});
      profileService.destroy();
      statLogger.destroy();
      await this.#dbManager.close().catch(() => {});
      this.#client.destroy();
      process.exit(0);
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  }
}

const REQUIRED_ENV = ['DISCORD_TOKEN', 'CLIENT_ID', 'MONGO_URI'];
const missingEnv = REQUIRED_ENV.filter((k) => !process.env[k]?.trim());
if (missingEnv.length > 0) {
  console.error(`[Core] Missing required environment variable(s): ${missingEnv.join(', ')}`);
  process.exit(1);
}

const bot = new AxolosBot();
bot.start().catch((err) => {
  console.error('[Core] Fatal startup error:', err);
  process.exit(1);
});
