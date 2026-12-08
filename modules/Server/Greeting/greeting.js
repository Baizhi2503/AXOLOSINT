import { Events } from 'discord.js';
import { BaseModule } from '../../../core/module.js';
import { BaseEmbed } from '../../../core/embed.js';
import { WelcomeRenderer } from './welcomeRenderer.js';

export default class GreetingModule extends BaseModule {
  constructor() {
    super('Greeting');
  }

  registerEvents(client) {
    client.on(Events.GuildMemberAdd, (member) => {
      this.#handleMemberJoin(member);
      this.#logJoinLeave(member, 'join');
    });
    client.on(Events.GuildMemberRemove, (member) => {
      this.#logJoinLeave(member, 'leave');
    });
  }

  async #logJoinLeave(member, type) {
    try {
      const channelId = process.env.JOIN_LEAVE_CHANNEL_ID?.trim();
      if (!channelId) return;

      const channel =
        member.guild.channels.cache.get(channelId) ||
        (await member.guild.channels.fetch(channelId).catch(() => null));
      if (!channel || !channel.isTextBased()) return;

      const isJoin = type === 'join';
      const user = member.user;
      const createdUnix = user?.createdTimestamp ? Math.floor(user.createdTimestamp / 1000) : null;
      const joinedUnix = member.joinedTimestamp ? Math.floor(member.joinedTimestamp / 1000) : null;

      const embedBuilt = new BaseEmbed({
        title: isJoin ? '📥 Member Joined' : '📤 Member Left',
        description: `<@${member.id}> (\`${user?.tag || member.id}\`)`,
        color: isJoin ? 0x00e5a0 : 0xff5a3c,
        footer: `AXOLOSINT • Member Count: ${member.guild.memberCount}`,
      })
        .addField('User ID', `\`${member.id}\``, true)
        .addField(
          isJoin ? 'Account Created' : 'Joined Server',
          isJoin
            ? createdUnix ? `<t:${createdUnix}:R>` : 'Unknown'
            : joinedUnix ? `<t:${joinedUnix}:R>` : 'Unknown',
          true
        )
        .build();

      if (user) {
        embedBuilt.embeds[0].setThumbnail(user.displayAvatarURL({ extension: 'png', size: 256 }));
      }

      await channel.send(embedBuilt);
    } catch (err) {
      console.error(`[Greeting] Failed to send ${type} log:`, err);
    }
  }

  async #handleMemberJoin(member) {
    try {
      const welcomeChannelId = process.env.WELCOME_CHANNEL_ID;
      if (!welcomeChannelId) {
        console.warn('[Greeting] WELCOME_CHANNEL_ID is not set in environment variables.');
        return;
      }

      const channel =
        member.guild.channels.cache.get(welcomeChannelId) ||
        (await member.guild.channels.fetch(welcomeChannelId).catch(() => null));

      if (!channel || !channel.isTextBased()) {
        console.warn(`[Greeting] Could not resolve text channel for WELCOME_CHANNEL_ID: ${welcomeChannelId}`);
        return;
      }

      const renderer = new WelcomeRenderer();
      const bannerAttachment = await renderer.render({
        username: member.displayName || member.user.username,
        avatarUrl: member.user.displayAvatarURL({ extension: 'png', size: 256 }),
        memberCount: member.guild.memberCount,
      });

      const description = [
        `Greetings ${member}, Welcome to AXOLOSINT~`,
        'We are glad to have you as part of our small community where we can grow and learn together. We hope you have a good stay ^^!!!',
      ].join('\n');

      const embedPayload = new BaseEmbed({
        title: '✨ New Member Arrived!',
        description,
        color: 0xff4f9e,
        footer: `AXOLOSINT • Member #${member.guild.memberCount}`,
      }).build();

      embedPayload.embeds[0].setImage('attachment://axo-welcome.png');
      embedPayload.files.push(bannerAttachment);

      await channel.send({
        content: `${member}`,
        ...embedPayload,
      });
    } catch (err) {
      console.error('[Greeting] Failed to send welcome message:', err);
    }
  }
}