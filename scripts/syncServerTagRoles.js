import 'dotenv/config';
import { Client, GatewayIntentBits } from 'discord.js';
import { DatabaseManager } from '../core/database.js';

const GUILD_ID = process.env.GUILD_ID?.trim();
const TAG_ROLE_ID = process.env.SERVER_TAG_ROLE_ID?.trim();

if (!process.env.DISCORD_TOKEN || !GUILD_ID || !TAG_ROLE_ID) {
  console.error('[SyncServerTag] Missing DISCORD_TOKEN, GUILD_ID, or SERVER_TAG_ROLE_ID in .env');
  process.exit(1);
}

async function main() {
  const dbManager = new DatabaseManager(process.env.MONGO_URI, 'axolosint');
  const db = await dbManager.connect();

  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  });

  await client.login(process.env.DISCORD_TOKEN);
  const guild = await client.guilds.fetch(GUILD_ID);
  const members = await guild.members.fetch();

  let granted = 0;
  let revoked = 0;

  for (const member of members.values()) {
    if (member.user.bot) continue;

    const pg = member.user.primaryGuild;
    const hasAdoptedTag = Boolean(pg?.identityEnabled && pg?.identityGuildId === GUILD_ID);
    const hasRole = member.roles.cache.has(TAG_ROLE_ID);

    if (hasAdoptedTag) {
      if (!hasRole) {
        await member.roles.add(TAG_ROLE_ID, 'Adopted AXOLOSINT server tag').catch(() => {});
        granted++;
      }
      await db.collection('profiles').updateOne(
        { guildId: GUILD_ID, userId: member.id, tagAdoptedAt: { $exists: false } },
        { $set: { tagAdoptedAt: Date.now(), updatedAt: new Date() } }
      );
    } else if (hasRole) {
      await member.roles.remove(TAG_ROLE_ID, 'Removed AXOLOSINT server tag').catch(() => {});
      await db.collection('profiles').updateOne(
        { guildId: GUILD_ID, userId: member.id },
        { $unset: { tagAdoptedAt: '' }, $set: { updatedAt: new Date() } }
      );
      revoked++;
    }
  }

  console.log(`[SyncServerTag] Done. Granted: ${granted}, Revoked: ${revoked}`);
  await dbManager.close();
  client.destroy();
}

main().catch((err) => {
  console.error('[SyncServerTag] Error:', err);
  process.exit(1);
});
