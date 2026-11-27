import { MongoClient } from 'mongodb';

export class DatabaseManager {
  #client;
  #db = null;
  #dbName;
  #mode;

  constructor(uri, dbName = 'axolosint', mode = 'public') {
    if (!uri) {
      throw new Error(`[DatabaseManager] Missing MongoDB URI for "${dbName}" (${mode}).`);
    }
    this.#client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
    });
    this.#dbName = dbName;
    this.#mode = mode;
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

    if (this.#mode === 'private') {
      await this.#ensurePrivateIndexes();
    } else {
      await this.#ensurePublicIndexes();
    }

    console.log(`[DatabaseManager] Connected to MongoDB (${this.#dbName} • ${this.#mode}).`);
    return this.#db;
  }

  async #ensurePublicIndexes() {
    await this.#db
      .collection('user_progress')
      .createIndex({ userId: 1, deckSlug: 1 }, { unique: true });

    await this.#db
      .collection('decks')
      .createIndex({ slug: 1 }, { unique: true });

    await this.#db
      .collection('cards')
      .createIndex({ deckSlug: 1 });
  }

  async #ensurePrivateIndexes() {
    await this.#db
      .collection('mod_cases')
      .createIndex({ guildId: 1, caseId: -1 }, { unique: true });

    await this.#db
      .collection('mod_cases')
      .createIndex({ guildId: 1, targetId: 1 });

    await this.#db
      .collection('mod_mutes')
      .createIndex({ guildId: 1, userId: 1 }, { unique: true });
  }

  collection(name) {
    if (!this.#db) {
      throw new Error('[DatabaseManager] Database not connected yet. Call connect() first.');
    }
    return this.#db.collection(name);
  }

  async close() {
    this.#client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 10000,
      family: 4,
      tls: true,
      minVersion: 'TLSv1.2',
      maxVersion: 'TLSv1.2',
    });
  }
}