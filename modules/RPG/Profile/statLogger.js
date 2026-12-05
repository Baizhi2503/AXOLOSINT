import { BaseEmbed } from '../../../core/embed.js';
import { STAT_KEYS } from './profileService.js';

const STAT_META = {
  anger: { emoji: '🔥', label: 'Anger' },
  kindness: { emoji: '💖', label: 'Kindness' },
  charm: { emoji: '✨', label: 'Charm' },
  intellect: { emoji: '🧠', label: 'Intellect' },
  joy: { emoji: '☀️', label: 'Joy' },
};

const LOG_FLUSH_INTERVAL_MS = 12_000;
const MAX_ENTRIES_PER_EMBED = 15;

export class StatLogger {
  #client = null;
  #buffer = new Map();
  #flushTimer;

  constructor() {
    this.#flushTimer = setInterval(() => this.flush(), LOG_FLUSH_INTERVAL_MS);
  }

  attachClient(client) {
    this.#client = client;
  }

  record(guildId, userId, deltas, source = 'Chat') {
    const hasChange = STAT_KEYS.some((k) => Number(deltas[k] || 0) !== 0);
    if (!hasChange) return;

    const key = `${guildId}:${userId}`;
    const existing = this.#buffer.get(key) || {
      guildId,
      userId,
      anger: 0,
      kindness: 0,
      charm: 0,
      intellect: 0,
      joy: 0,
      triggers: new Set(),
    };

    for (const stat of STAT_KEYS) {
      existing[stat] += Number(deltas[stat] || 0);
    }

    for (const item of String(source).split(',')) {
      const clean = item.trim();
      if (clean) existing.triggers.add(clean);
    }

    this.#buffer.set(key, existing);

    if (this.#buffer.size >= MAX_ENTRIES_PER_EMBED) {
      this.flush();
    }
  }

  #formatDeltaLine(entry) {
    const parts = [];
    for (const stat of STAT_KEYS) {
      const val = entry[stat];
      if (!val) continue;
      const sign = val > 0 ? `+${val}` : `${val}`;
      const { emoji, label } = STAT_META[stat];
      parts.push(`${emoji} ${label} \`${sign}\``);
    }
    if (!parts.length) return null;

    const triggerList = [...entry.triggers];
    const shown = triggerList.slice(0, 6).join(', ');
    const overflow = triggerList.length > 6 ? ` +${triggerList.length - 6} more` : '';

    return `<@${entry.userId}> • ${parts.join('  |  ')}\n↳ **Triggers:** ${shown}${overflow}`;
  }

  async flush() {
    if (!this.#client || this.#buffer.size === 0) return;

    const channelId = process.env.STATS_LOG_CHANNEL_ID;
    if (!channelId) {
      this.#buffer.clear();
      return;
    }

    const entries = Array.from(this.#buffer.values());
    this.#buffer.clear();

    const byGuild = new Map();
    for (const entry of entries) {
      const line = this.#formatDeltaLine(entry);
      if (!line) continue;
      if (!byGuild.has(entry.guildId)) byGuild.set(entry.guildId, []);
      byGuild.get(entry.guildId).push(line);
    }

    if (byGuild.size === 0) return;

    const channel =
      this.#client.channels.cache.get(channelId) ||
      (await this.#client.channels.fetch(channelId).catch(() => null));

    if (!channel || !channel.isTextBased()) return;

    for (const [, lines] of byGuild.entries()) {
      for (let i = 0; i < lines.length; i += MAX_ENTRIES_PER_EMBED) {
        const chunk = lines.slice(i, i + MAX_ENTRIES_PER_EMBED);
        const embedBuilt = new BaseEmbed({
          title: '📊 Operator Stat Telemetry',
          description: chunk.join('\n'),
          color: 0xff4f9e,
          footer: 'AXOLOSINT • Coalesced Stat Log',
        }).build();

        await channel
          .send({
            ...embedBuilt,
            allowedMentions: { users: [] },
          })
          .catch((err) => {
            console.error('[StatLogger] Failed sending stat log:', err);
          });
      }
    }
  }

  destroy() {
    clearInterval(this.#flushTimer);
  }
}