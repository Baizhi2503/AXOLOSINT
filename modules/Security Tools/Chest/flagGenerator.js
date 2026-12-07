import crypto from 'node:crypto';

const FALLBACK_WORDS = [
  'CIPHER', 'KERNEL', 'SOCKET', 'PACKET', 'SHADOW', 'VECTOR', 'PHANTOM', 'BEACON',
  'NEXUS', 'QUANTUM', 'DAEMON', 'PAYLOAD', 'SENTINEL', 'OBSIDIAN', 'ORACLE', 'RELAY',
  'VERTEX', 'TROJAN', 'SANDBOX', 'KEYSTONE', 'EMBER', 'MIRAGE', 'CHRONO', 'VORTEX',
  'TITAN', 'HELIX', 'PRISM', 'CHRONICLE', 'DRIFT', 'PULSE', 'SIGIL', 'AEGIS',
];

const CACHE_TTL_MS = 30 * 60 * 1000;
const RECENT_USED_CAP = 120;

export class FlagGenerator {
  #cachedWords = [];
  #cacheExpiresAt = 0;
  #recentFlags = new Set();

  #sanitizeWord(raw) {
    const cleaned = String(raw || '')
      .toUpperCase()
      .replace(/[^A-Z]/g, '');
    if (cleaned.length < 4 || cleaned.length > 10) return null;
    return cleaned;
  }

  async #fetchRemoteWords() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    try {
      const topics = ['security', 'network', 'code', 'system', 'signal'];
      const topic = topics[crypto.randomInt(0, topics.length)];
      const res = await fetch(`https://api.datamuse.com/words?ml=${encodeURIComponent(topic)}&max=80`, {
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const json = await res.json();
      if (!Array.isArray(json)) return [];

      return json
        .map((item) => this.#sanitizeWord(item?.word))
        .filter(Boolean);
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }

  async #getWordPool() {
    const now = Date.now();
    if (this.#cachedWords.length >= 16 && this.#cacheExpiresAt > now) {
      return this.#cachedWords;
    }

    const remote = await this.#fetchRemoteWords();
    const merged = Array.from(new Set([...remote, ...FALLBACK_WORDS]));
    this.#cachedWords = merged;
    this.#cacheExpiresAt = now + CACHE_TTL_MS;
    return this.#cachedWords;
  }

  #pickWord(pool) {
    const idx = crypto.randomInt(0, pool.length);
    return pool[idx];
  }

  async nextFlag() {
    const pool = await this.#getWordPool();

    for (let attempt = 0; attempt < 25; attempt++) {
      const w1 = this.#pickWord(pool);
      let w2 = this.#pickWord(pool);
      if (w2 === w1) {
        w2 = FALLBACK_WORDS[(attempt + crypto.randomInt(1, FALLBACK_WORDS.length)) % FALLBACK_WORDS.length];
      }
      const candidate = `AXO-{${w1}_${w2}}`;
      if (!this.#recentFlags.has(candidate)) {
        this.#recentFlags.add(candidate);
        if (this.#recentFlags.size > RECENT_USED_CAP) {
          const oldest = this.#recentFlags.values().next().value;
          this.#recentFlags.delete(oldest);
        }
        return candidate;
      }
    }

    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `AXO-{${this.#pickWord(pool)}_${suffix}}`;
  }
}