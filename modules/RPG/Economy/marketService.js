import { EMOJIS, formatAXPlain } from '../../../core/emojis.js';
import { STAT_KEYS, round1 } from '../Profile/profileService.js';
import {
  ALL_MARKET_ITEMS,
  MYSTERY_BOX_CATALOG,
  POTION_CATALOG,
  WEAPON_CATALOG,
} from './economyData.js';

const ROTATION_INTERVAL_MS = 6 * 60 * 60 * 1000;

export class MarketService {
  #db;
  #profileService;

  constructor(db, profileService) {
    this.#db = db;
    this.#profileService = profileService;
  }

  #pickRandom(arr, count) {
    return [...arr].sort(() => Math.random() - 0.5).slice(0, count);
  }

  async getCurrentRotation(guildId) {
    const col = this.#db.collection('market_rotations');
    const now = Date.now();
    const existing = await col.findOne({ _id: guildId });

    if (existing && Number(existing.expiresAt) > now && Array.isArray(existing.items)) {
      return existing;
    }

    const selectedPotions = this.#pickRandom(POTION_CATALOG, 4);
    const selectedWeapons = this.#pickRandom(WEAPON_CATALOG, 4);
    const selectedBoxes = this.#pickRandom(MYSTERY_BOX_CATALOG, 4);

    const items = [...selectedPotions, ...selectedWeapons, ...selectedBoxes].map((item) => ({
      ...item,
      stockLeft: item.maxStock,
    }));

    const rotation = {
      _id: guildId,
      refreshedAt: now,
      expiresAt: now + ROTATION_INTERVAL_MS,
      items,
    };

    await col.replaceOne({ _id: guildId }, rotation, { upsert: true });
    return rotation;
  }

  async buyItem(guildId, userId, itemId) {
    const rotation = await this.getCurrentRotation(guildId);
    const item = rotation.items.find((i) => i.id === itemId);
    if (!item) {
      return { ok: false, reason: 'That item is not in the current 6-hour market rotation.' };
    }
    if (item.stockLeft <= 0) {
      return { ok: false, reason: `**${item.name}** is **SOLD OUT** until the next refresh!` };
    }

    const { perks } = await this.#profileService.getMemberPerks(guildId, userId);
    const effectivePrice = perks.topRoleCount >= 5 ? 999999 : item.price;

    const spent = await this.#profileService.spendCurrency(guildId, userId, effectivePrice);
    if (!spent.ok) {
      return {
        ok: false,
        reason: `You need **${formatAXPlain(effectivePrice)}**, but only have **${formatAXPlain(spent.profile?.wallet ?? 0)}**.`,
      };
    }

    const stockUpdate = await this.#db.collection('market_rotations').updateOne(
      { _id: guildId, 'items.id': itemId, 'items.stockLeft': { $gte: 1 } },
      { $inc: { 'items.$.stockLeft': -1 } }
    );

    if (stockUpdate.modifiedCount === 0) {
      await this.#profileService.addCurrency(guildId, userId, effectivePrice, false);
      return { ok: false, reason: `**${item.name}** just sold out!` };
    }

    const cleanKey = item.id.replace(/^weapon_/, '');
    try {
      await this.#db.collection('profiles').updateOne(
        { guildId, userId },
        {
          $inc: { [`inventory.${cleanKey}`]: 1 },
          $set: { updatedAt: new Date() },
        }
      );
    } catch (err) {
      await this.#db.collection('market_rotations').updateOne(
        { _id: guildId, 'items.id': itemId },
        { $inc: { 'items.$.stockLeft': 1 } }
      ).catch(() => {});
      await this.#profileService.addCurrency(guildId, userId, effectivePrice, false).catch(() => {});
      throw err;
    }

    return { ok: true, item: { ...item, price: effectivePrice }, newWallet: spent.profile.wallet };
  }

  async openMysteryBox(guildId, userId, boxKey) {
    const meta = MYSTERY_BOX_CATALOG.find((b) => b.id === boxKey);
    if (!meta) return { ok: false, reason: 'Invalid mystery box.' };

    const res = await this.#db.collection('profiles').findOneAndUpdate(
      { guildId, userId, [`inventory.${boxKey}`]: { $gte: 1 } },
      { $inc: { [`inventory.${boxKey}`]: -1 } },
      { returnDocument: 'after' }
    );
    const updated = res && 'value' in res ? res.value : res;
    if (!updated) {
      return { ok: false, reason: `You don't own any **${meta.name}**.` };
    }

    const tier = meta.tier;
    const coinRanges = {
      1: [60, 200],
      2: [180, 480],
      3: [400, 950],
      4: [900, 1900],
    };
    const [minC, maxC] = coinRanges[tier];
    const coinWon = Math.floor(Math.random() * (maxC - minC + 1)) + minC;
    await this.#profileService.addCurrency(guildId, userId, coinWon, true);

    const rewardLines = [`${EMOJIS.currency} **${formatAXPlain(coinWon)}**`];

    if (tier >= 2 && Math.random() < 0.65) {
      const pool =
        tier === 4
          ? POTION_CATALOG.filter((p) => p.multiplier >= 2.0)
          : tier === 3
            ? POTION_CATALOG.filter((p) => p.multiplier >= 1.5)
            : POTION_CATALOG.filter((p) => p.multiplier <= 1.5);
      const wonPotion = pool[Math.floor(Math.random() * pool.length)];
      if (wonPotion) {
        await this.#db.collection('profiles').updateOne(
          { guildId, userId },
          { $inc: { [`inventory.${wonPotion.id}`]: 1 } }
        );
        rewardLines.push(`${EMOJIS.potion} **1x ${wonPotion.name}**`);
      }
    }

    if (tier >= 3 && Math.random() < 0.5) {
      const wonWeapon = WEAPON_CATALOG[Math.floor(Math.random() * WEAPON_CATALOG.length)];
      const cleanKey = wonWeapon.id.replace(/^weapon_/, '');
      await this.#db.collection('profiles').updateOne(
        { guildId, userId },
        { $inc: { [`inventory.${cleanKey}`]: 1 } }
      );
      rewardLines.push(`🎁 **1x ${wonWeapon.name}**`);
    }

    return { ok: true, boxName: meta.name, rewards: rewardLines };
  }

  async consumePotion(guildId, userId, potionId) {
    const meta = POTION_CATALOG.find((p) => p.id === potionId);
    if (!meta) return { ok: false, reason: 'Unknown potion.' };

    const res = await this.#db.collection('profiles').findOneAndUpdate(
      { guildId, userId, [`inventory.${potionId}`]: { $gte: 1 } },
      { $inc: { [`inventory.${potionId}`]: -1 } },
      { returnDocument: 'after' }
    );
    const updated = res && 'value' in res ? res.value : res;
    if (!updated) return { ok: false, reason: `You don't have any **${meta.name}**.` };

    const { perks } = await this.#profileService.getMemberPerks(guildId, userId);
    const effectiveMult =
      meta.multiplier > 1.0
        ? round1(meta.multiplier * perks.potionBonusMultiplier)
        : meta.multiplier;

    if (meta.effectType === 'health') {
      const delta =
        meta.multiplier < 1.0
          ? -Math.round(20 / meta.multiplier)
          : Math.round(25 * effectiveMult);
      const vitals = await this.#profileService.modifyVitals(guildId, userId, {
        healthDelta: delta,
        reason: `Drank ${meta.name}`,
      });
      return {
        ok: true,
        summary: `${EMOJIS.potion} Drank **${meta.name}**! Health is now **${vitals.health}%**.`,
      };
    }

    const now = Date.now();
    const buffEntry = {
      type: meta.effectType,
      multiplier: effectiveMult,
      label: `${meta.name} (${effectiveMult}x)`,
      expiresAt: now + meta.durationMs,
    };

    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      { $pull: { activeBuffs: { expiresAt: { $lte: now } } } }
    );
    await this.#db.collection('profiles').updateOne(
      { guildId, userId },
      { $push: { activeBuffs: buffEntry } }
    );

    return {
      ok: true,
      summary: `${EMOJIS.potion} Activated **${meta.name}** at **${effectiveMult}x** power for **${Math.round(meta.durationMs / 60_000)} minutes**!`,
    };
  }

  async #isModeratorTarget(client, guildId, targetId) {
    const modRoleId = process.env.MODERATOR_ROLE_ID?.trim();
    if (!modRoleId || !client) return false;

    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return false;

    const targetMember = await guild.members.fetch(targetId).catch(() => null);
    if (!targetMember) return false;

    return targetMember.roles.cache.has(modRoleId);
  }

  async useWeapon(client, guildId, attackerId, targetId, weaponKey, statChoice = null) {
    if (attackerId === targetId) {
      return { ok: false, reason: 'You cannot target yourself with a weapon.' };
    }

    const res = await this.#db.collection('profiles').findOneAndUpdate(
      { guildId, userId: attackerId, [`inventory.${weaponKey}`]: { $gte: 1 } },
      { $inc: { [`inventory.${weaponKey}`]: -1 } },
      { returnDocument: 'after' }
    );
    const updated = res && 'value' in res ? res.value : res;
    if (!updated) {
      return { ok: false, reason: 'You do not own that weapon.' };
    }

    // Moderator immunity: item is consumed, no debuff/damage is applied
    if (await this.#isModeratorTarget(client, guildId, targetId)) {
      return {
        ok: true,
        publicMsg: 'Hmm, the item worked but the person seems immune. Unfortunate of you.',
      };
    }

    const { perks: attackerPerks } = await this.#profileService.getMemberPerks(guildId, attackerId);

    if (weaponKey === 'mute_hammer') {
      const durationMs = Math.round(60_000 * attackerPerks.damageMultiplier);
      const applied = client.moderationAction
        ? await client.moderationAction.applySystemMute(
            client,
            guildId,
            targetId,
            durationMs,
            `Bonked by <@${attackerId}> using a Mute Hammer`
          )
        : false;
      if (!applied) {
        await this.#db.collection('profiles').updateOne(
          { guildId, userId: attackerId },
          { $inc: { [`inventory.${weaponKey}`]: 1 } }
        );
        return {
          ok: false,
          reason: 'Could not mute that target (verify `MUTE_ROLE_ID` is configured below AXO\'s role).',
        };
      }
      const secs = Math.round(durationMs / 1000);
      return {
        ok: true,
        publicMsg: `${EMOJIS.hammer} <@${attackerId}> swung the **Mute Hammer** and muted <@${targetId}> for **${secs} seconds**!`,
      };
    }

    if (weaponKey === 'flashbang') {
      const baseSeconds = 180;
      const totalSeconds = Math.round(baseSeconds * attackerPerks.damageMultiplier);
      const durationMs = totalSeconds * 1000;

      if (!client.moderationAction) {
        await this.#db.collection('profiles').updateOne(
          { guildId, userId: attackerId },
          { $inc: { [`inventory.${weaponKey}`]: 1 } }
        );
        return { ok: false, reason: 'Moderation service unavailable.' };
      }

      const applied = await client.moderationAction.applySystemBlind(
        client,
        guildId,
        targetId,
        durationMs,
        `Flashbanged by <@${attackerId}>`
      );

      if (!applied) {
        await this.#db.collection('profiles').updateOne(
          { guildId, userId: attackerId },
          { $inc: { [`inventory.${weaponKey}`]: 1 } }
        );
        return {
          ok: false,
          reason: 'Could not blind that target (verify `BLIND_ROLE_ID` is configured below AXO\'s role).',
        };
      }

      const mins = (totalSeconds / 60).toFixed(1).replace(/\.0$/, '');
      return {
        ok: true,
        publicMsg: `${EMOJIS.blind} **FLASHBANG OUT!** <@${attackerId}> blinded <@${targetId}> for **${mins} minutes** — their message history is wiped!`,
      };
    }

    if (weaponKey === 'revolver') {
      const targetDies = Math.random() < 0.5;
      if (targetDies) {
        await this.#profileService.modifyVitals(guildId, targetId, {
          healthDelta: -100,
          reason: `Shot by ${attackerId} with the Russian Roulette Revolver`,
          killerId: attackerId,
        });
        return {
          ok: true,
          publicMsg: `${EMOJIS.weapon} **BANG!** <@${attackerId}> spun the **Revolver** and eliminated <@${targetId}>!`,
        };
      }

      if (await this.#isModeratorTarget(client, guildId, attackerId)) {
        return {
          ok: true,
          publicMsg: `${EMOJIS.weapon} **CLICK...** The **Revolver** jammed and shattered harmlessly against <@${attackerId}>'s moderator armor!`,
        };
      }

      await this.#profileService.modifyVitals(guildId, attackerId, {
        healthDelta: -100,
        reason: 'Russian Roulette Revolver backfired',
        killerId: attackerId,
      });
      return {
        ok: true,
        publicMsg: `${EMOJIS.weapon} **CLICK... BANG!** The **Revolver** backfired and <@${attackerId}> eliminated themselves!`,
      };
    }

    if (weaponKey === 'stat_neutralizer') {
      const chosenStat = STAT_KEYS.includes(statChoice)
        ? statChoice
        : STAT_KEYS[Math.floor(Math.random() * STAT_KEYS.length)];

      const drain = round1(5.0 * attackerPerks.damageMultiplier);
      await this.#profileService.adjustStats(
        guildId,
        targetId,
        { [chosenStat]: -drain },
        `Stat Neutralizer by ${attackerId}`
      );
      return {
        ok: true,
        publicMsg: `${EMOJIS.neutralizer} <@${attackerId}> injected <@${targetId}> with a **Stat Neutralizer**, draining **-${drain.toFixed(1)} ${chosenStat.toUpperCase()}**!`,
      };
    }

    if (weaponKey === 'emp_jammer') {
      await this.#profileService.getOrCreateProfile(guildId, targetId);
      const now = Date.now();
      await this.#db.collection('profiles').updateOne(
        { guildId, userId: targetId },
        { $pull: { activeBuffs: { expiresAt: { $lte: now } } } }
      );
      await this.#db.collection('profiles').updateOne(
        { guildId, userId: targetId },
        {
          $push: {
            activeBuffs: {
              type: 'chat_xp',
              multiplier: 0,
              label: 'EMP XP Jammer',
              expiresAt: now + 30 * 60 * 1000,
            },
          },
        }
      );
      return {
        ok: true,
        publicMsg: `📡 <@${attackerId}> detonated an **EMP XP Jammer** on <@${targetId}> — their Chat XP is jammed for **30 minutes**!`,
      };
    }

    if (weaponKey === 'packet_sniffer') {
      const victim = await this.#profileService.getOrCreateProfile(guildId, targetId);
      const pct = (0.08 + Math.random() * 0.07) * attackerPerks.damageMultiplier;
      const stolen = round1(Math.min(victim.wallet, victim.wallet * pct));
      if (stolen <= 0) {
        return {
          ok: true,
          publicMsg: `🕵️ <@${attackerId}> ran a **Packet Sniffer** on <@${targetId}>, but their wallet was empty (**AX$0**)!`,
        };
      }

      const spent = await this.#profileService.spendCurrency(guildId, targetId, stolen);
      if (!spent.ok) {
        return {
          ok: true,
          publicMsg: `🕵️ <@${attackerId}> ran a **Packet Sniffer** on <@${targetId}>, but their wallet was empty (**AX$0**)!`,
        };
      }
      await this.#profileService.addCurrency(guildId, attackerId, stolen, false);
      return {
        ok: true,
        publicMsg: `🕵️ <@${attackerId}> sniffed **${formatAXPlain(stolen)}** straight out of <@${targetId}>'s wallet!`,
      };
    }

    return { ok: false, reason: 'That item cannot be used as a weapon.' };
  }

  getItemDisplayName(key) {
    const found =
      ALL_MARKET_ITEMS.find((i) => i.id === key || i.id === `weapon_${key}`) || null;
    return found ? found.name : key;
  }
}