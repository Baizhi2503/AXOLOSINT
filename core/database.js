import { MongoClient } from 'mongodb';

export class DatabaseManager {
  #client;
  #db = null;
  #dbName;

  constructor(uri, dbName = 'axolosint') {
    if (!uri) {
      throw new Error('[DatabaseManager] MONGO_URI is missing in environment variables.');
    }
    this.#client = new MongoClient(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
    });
    this.#dbName = dbName;
  }

  async connect() {
    if (this.#db) return this.#db;
    await this.#client.connect();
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
      console.log('[DatabaseManager] Connection closed.');
    }
  }
}