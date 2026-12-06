import { MongoClient } from 'mongodb';

export class DatabaseManager {
  #client;
  #db = null;
  #dbName;

  constructor(uri, dbName = 'axolosint') {
    if (!uri) {
      throw new Error(`[DatabaseManager] Missing MongoDB URI for "${dbName}".`);
    }
    this.#client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
    });
    this.#dbName = dbName;
  }

  async connect() {
    if (this.#db) return this.#db;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await this.#client.connect();
        break;
      } catch (err) {
        if (attempt === 2) throw err;
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
    this.#db = this.#client.db(this.#dbName);
    await this.#ensureIndexes();

    console.log(`[DatabaseManager] Connected to MongoDB (${this.#dbName}).`);
    return this.#db;
  }

  async #ensureIndexes() {
    await this.#db
      .collection('user_progress')
      .createIndex({ userId: 1, deckSlug: 1 }, { unique: true });

    await this.#db
      .collection('decks')
      .createIndex({ slug: 1 }, { unique: true });

    await this.#db
      .collection('cards')
      .createIndex({ deckSlug: 1 });

    await this.#db
      .collection('profiles')
      .createIndex({ guildId: 1, userId: 1 }, { unique: true });

    await this.#db
      .collection('referral_ciphers')
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      
    await this.#db
      .collection('referral_support_kicks')
      .createIndex({ kickAt: 1 }, { expireAfterSeconds: 3600 });

    await this.#db
      .collection('quiz_questions')
      .createIndex({ deckSlug: 1 });

    await this.#db
      .collection('stocks')
      .createIndex({ ticker: 1 }, { unique: true });

    await this.#db
      .collection('mod_mutes')
      .createIndex({ guildId: 1, userId: 1 }, { unique: true });

    await this.#db
      .collection('mod_blinds')
      .createIndex({ guildId: 1, userId: 1 }, { unique: true });

    await this.#db
      .collection('portfolio_history')
      .createIndex({ guildId: 1, userId: 1, recordedAt: 1 });
  }

  collection(name) {
    if (!this.#db) {
      throw new Error('[DatabaseManager] Database not connected yet. Call connect() first.');
    }
    return this.#db.collection(name);
  }

  async close() {
    if (this.#client) {
      await this.#client.close();
      this.#db = null;
    }
  }
}