import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
} from 'discord.js';
import { BaseEmbed } from '../../../core/embed.js';
import { EMOJIS } from '../../../core/emojis.js';

const DEATH_TIMEOUT_MS = 5 * 60 * 1000;

export class DeathService {
  #db;
  #profileService;
  #client = null;
  #vaultPath;
  #reviveTimers = new Map();

  constructor(db, profileService) {
    this.#db = db;
    this.#profileService = profileService;
    this.#vaultPath = path.join(process.cwd(), 'data', 'death_vault.json');
  }

  attachClient(client) {
    this.#client = client;
  }

  async #readVault() {
    try {
      const raw = await fs.readFile(this.#vaultPath, 'utf-8');
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }

  async #writeVault(vault) {
    await fs.mkdir(path.dirname(this.#vaultPath), { recursive: true });
    await fs.writeFile(this.#vaultPath, JSON.stringify(vault, null, 2), 'utf-8');
  }

  async restorePendingRevives(client) {
    const records = await this.#db.collection('death_vault').find({}).toArray();
    const now = Date.now();

    for (const record of records) {
      const remaining = Number(record.expiresAt) - now;
      if (remaining <= 0) {
        await this.reviveUser(record.guildId, record.userId, 'Timer Expired');
      } else {
        this.#scheduleAutoRevive(client, record.guildId, record.userId, remaining);
      }
    }
  }

  #scheduleAutoRevive(client, guildId, userId, delayMs) {
    const key = `${guildId}:${userId}`;
    if (this.#reviveTimers.has(key)) {
      clearTimeout(this.#reviveTimers.get(key));
    }

    const timer = setTimeout(() => {
      this.#reviveTimers.delete(key);
      this.reviveUser(guildId, userId, '5-Minute Ghost Timer Expired');
    }, Math.max(0, delayMs));

    this.#reviveTimers.set(key, timer);
  }

  async killUser(guildId, userId, reason = 'Fatal Damage', killerId = null) {
    if (!this.#client) return false;

    const guild = await this.#client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return false;

    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member || member.user.bot) return false;

    const key = `${guildId}:${userId}`;
    const existing = await this.#db.collection('death_vault').findOne({ _id: key });
    if (existing) return false;

    const botMember = guild.members.me;
    const ghostRoleId = process.env.GHOST_ROLE_ID?.trim();

    const savedRoleIds = member.roles.cache
      .filter((r) => r.id !== guild.id && !r.managed && r.id !== ghostRoleId)
      .map((r) => r.id);

    const removableRoles = member.roles.cache.filter(
      (r) =>
        r.id !== guild.id &&
        !r.managed &&
        r.id !== ghostRoleId &&
        r.position < botMember.roles.highest.position
    );

    const vaultRecord = {
      _id: key,
      guildId,
      userId,
      savedRoleIds,
      reason,
      killerId,
      diedAt: Date.now(),
      expiresAt: Date.now() + DEATH_TIMEOUT_MS,
    };
    await this.#db.collection('death_vault').updateOne(
      { _id: key },
      { $setOnInsert: vaultRecord },
      { upsert: true }
    );
    await this.#profileService.recordKillDeath(guildId, userId, killerId);

    if (removableRoles.size > 0) {
      await member.roles.remove(removableRoles, `[AXO Death] ${reason}`).catch(() => {});
    }

    if (ghostRoleId) {
      const ghostRole =
        guild.roles.cache.get(ghostRoleId) ||
        (await guild.roles.fetch(ghostRoleId).catch(() => null));
      if (ghostRole && ghostRole.position < botMember.roles.highest.position) {
        await member.roles.add(ghostRoleId, `[AXO Death] ${reason}`).catch(() => {});
      }
    }

    if (
      member.id !== guild.ownerId &&
      !member.permissions.has(PermissionFlagsBits.Administrator) &&
      member.moderatable
    ) {
      await member.timeout(DEATH_TIMEOUT_MS, `[AXO Death] ${reason}`).catch(() => {});
    }

    this.#scheduleAutoRevive(this.#client, guildId, userId, DEATH_TIMEOUT_MS);

    const profile = await this.#profileService.getOrCreateProfile(guildId, userId);
    const reviveTokens = Number(profile.inventory?.revive_token || 0);

    const killerLine = killerId ? `**Eliminated By:** <@${killerId}>\n` : '';
    const dmEmbed = new BaseEmbed({
      title: `${EMOJIS.ghost} You Have Died in ${guild.name}!`,
      description: [
        `${killerLine}**Cause of Death:** ${reason}`,
        `All of your server roles have been stripped and locked in the Ghost Vault, and you have been timed out for **5 minutes**.`,
        reviveTokens > 0
          ? `${EMOJIS.revive} You have **${reviveTokens}x Revive Token** in your inventory! Click below to revive immediately.`
          : `*You have no Revive Tokens — wait 5 minutes for automatic resurrection.*`,
      ].join('\n\n'),
      color: 0x7f8c8d,
      footer: 'AXOLOSINT • Death & Resurrection System',
    }).build();

    const components = [];
    if (reviveTokens > 0) {
      components.push(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`revive:use:${guildId}:${userId}`)
            .setLabel(`Use Revive Token (${reviveTokens} left)`)
            .setEmoji(EMOJIS.revive)
            .setStyle(ButtonStyle.Success)
        )
      );
    }

    await member.user.send({ ...dmEmbed, components }).catch(() => {});
    return true;
  }

  async reviveUser(guildId, userId, source = 'Revive Token') {
    const key = `${guildId}:${userId}`;
    if (this.#reviveTimers.has(key)) {
      clearTimeout(this.#reviveTimers.get(key));
      this.#reviveTimers.delete(key);
    }

    const delRes = await this.#db.collection('death_vault').findOneAndDelete({ _id: key });
    const record = delRes && 'value' in delRes ? delRes.value : delRes;
    if (!record) return { ok: false, reason: 'You are not currently dead.' };

    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      { $set: { health: 50, updatedAt: new Date() } }
    );

    if (!this.#client) return { ok: true };

    const guild = await this.#client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return { ok: true };

    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) return { ok: true };

    const botMember = guild.members.me;
    const ghostRoleId = process.env.GHOST_ROLE_ID?.trim();

    if (member.isCommunicationDisabled()) {
      await member.timeout(null, `[AXO Revive] ${source}`).catch(() => {});
    }

    if (ghostRoleId && member.roles.cache.has(ghostRoleId)) {
      await member.roles.remove(ghostRoleId, `[AXO Revive] ${source}`).catch(() => {});
    }

    const rolesToRestore = (record.savedRoleIds || [])
      .map((id) => guild.roles.cache.get(id))
      .filter((r) => r && !r.managed && r.position < botMember.roles.highest.position);

    if (rolesToRestore.length > 0) {
      await member.roles.add(rolesToRestore, `[AXO Revive] ${source}`).catch(() => {});
    }

    return { ok: true };
  }
}