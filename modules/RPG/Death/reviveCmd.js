import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { EMOJIS } from '../../../core/emojis.js';

export class ReviveCommand {
  #db;
  #deathService;

  constructor(db, deathService) {
    this.#db = db;
    this.#deathService = deathService;
    this.cooldown = 5;

    this.data = new SlashCommandBuilder()
      .setName('revive')
      .setDescription('Consume a Revive Token to immediately resurrect yourself and restore your roles');
  }

  async #consumeTokenAndRevive(guildId, userId) {
    const res = await this.#db.collection('profiles').findOneAndUpdate(
      { guildId, userId, 'inventory.revive_token': { $gte: 1 } },
      { $inc: { 'inventory.revive_token': -1 } },
      { returnDocument: 'after' }
    );

    const updated = res && 'value' in res ? res.value : res;
    if (!updated) {
      return { ok: false, reason: 'You do not have any Revive Tokens in your inventory.' };
    }

    const revived = await this.#deathService.reviveUser(guildId, userId, 'Revive Token');
    if (!revived.ok) {
      await this.#db.collection('profiles').updateOne(
        { guildId, userId },
        { $inc: { 'inventory.revive_token': 1 } }
      );
      return revived;
    }

    return { ok: true };
  }

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'Run `/revive` or click the button in your Death DM.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await this.#consumeTokenAndRevive(interaction.guild.id, interaction.user.id);

    if (!result.ok) {
      return interaction.editReply({ content: `❌ ${result.reason}` });
    }

    await interaction.editReply({
      content: `${EMOJIS.revive} **Resurrected!** Your Ghost status has been cleared, your roles are restored, and your HP is set to **50%**.`,
    });
  }

  async handleButton(interaction) {
    const [, action, guildId, targetUserId] = interaction.customId.split(':');
    if (action !== 'revive' && action !== 'use') return;

    if (interaction.user.id !== targetUserId) {
      return interaction.reply({
        content: 'This revive prompt does not belong to you.',
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferUpdate();
    const result = await this.#consumeTokenAndRevive(guildId, targetUserId);

    if (!result.ok) {
      await interaction.followUp({
        content: `❌ ${result.reason}`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await interaction.editReply({
      content: `${EMOJIS.revive} **Revive Token Used!** Your timeout was removed, your roles have been restored, and your HP is back at **50%**.`,
      embeds: [],
      components: [],
    });
  }
}