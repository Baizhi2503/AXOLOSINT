import { Events } from 'discord.js';
import { BaseModule } from '../../../core/module.js';
import { BaseEmbed } from '../../../core/embed.js';
import { WelcomeRenderer } from './welcomeRenderer.js';

export default class GreetingModule extends BaseModule {
  constructor() {
    super('Greeting');
  }

  registerEvents(client) {
    client.on(Events.GuildMemberAdd, (member) => this.#handleMemberJoin(member));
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