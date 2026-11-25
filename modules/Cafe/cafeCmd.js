import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ActionRowBuilder,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import {
  createOrderEmbed,
  getCookingEmbed,
  getDeliveryButtons,
  getMYODButtons,
  getOrderButtons,
  getTipButtons,
  getYesNoButtons,
} from './embedBuilder.js';
import * as menuLogic from './menuLogic.js';
import { calculatePrepTime, constructMYODName, finalizeDelivery } from './cafeUtils.js';
import { renderCounterBanner } from './counterArt.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const myodData = JSON.parse(fs.readFileSync(path.join(__dirname, 'myod_data.json'), 'utf-8'));

export class CafeCommand {
  #activeOrders = new Map();

  constructor() {
    this.cooldown = 5;
    this.data = new SlashCommandBuilder()
      .setName('cafe')
      .setDescription("Open AXO's Star-View Cafe order terminal")
      .addUserOption((opt) =>
        opt.setName('customer').setDescription('Member ordering (defaults to you)')
      );
  }

  #withCounter(payload, line1, line2) {
    const banner = renderCounterBanner(line1, line2);
    if (payload.embeds?.length) {
      payload.embeds[0].setImage('attachment://cafe-counter.png');
    }
    return {
      ...payload,
      files: [banner],
      attachments: [],
    };
  }

  async execute(interaction) {
    const customer = interaction.options.getUser('customer') || interaction.user;

    const dineInId = process.env.DINE_IN_CHANNEL_ID;
    const cafeChannel =
      (dineInId ? await interaction.client.channels.fetch(dineInId).catch(() => null) : null) ||
      interaction.channel;

    const targetMember =
      customer.id === interaction.user.id
        ? interaction.member
        : await interaction.guild?.members.fetch(customer.id).catch(() => null);
    const displayName = targetMember?.displayName || customer.username;

    this.#activeOrders.set(customer.id, {
      customer,
      displayName,
      items: [],
      currentMenu: 'sig',
      currentPage: 1,
      status: 'ordering',
      myodData: {},
      myodStep: 0,
      myodDirection: 1,
      tip: 0,
      deliveryType: null,
    });

    const banner = renderCounterBanner(
      `Welcome in, ${displayName}!`,
      'What can I get started for you today?'
    );

    const terminalMsg = await cafeChannel.send({
      content: `☕ **Welcome to the Lounge, ${customer}!**`,
      embeds: [createOrderEmbed(customer, [])],
      components: getOrderButtons(),
      files: [banner],
    });

    if (cafeChannel.id === interaction.channelId) {
      await interaction.reply({
        content: `☕ Your order terminal is open above, ${customer}!`,
        flags: MessageFlags.Ephemeral,
      });
    } else {
      await interaction.reply({
        content: `☕ Your order terminal is ready in <#${cafeChannel.id}> — [Jump to Table](${terminalMsg.url})`,
        flags: MessageFlags.Ephemeral,
      });
    }
  }

  #renderMYODStep(session) {
    if (session.myodStep < 0) session.myodStep = 0;

    if (session.myodStep < myodData.steps.length) {
      const step = myodData.steps[session.myodStep];
      let skip = false;

      if ((step.id === 'type' || step.id === 'shots') && session.myodData.isCoffee?.label === 'No') skip = true;
      if (step.id === 'flavor_shots' && (!session.myodData.flavor || session.myodData.flavor.label === 'None')) skip = true;
      if (step.id === 'ice' && session.myodData.temp?.label === 'Hot') skip = true;

      if (skip) {
        session.myodStep += session.myodDirection || 1;
        return this.#renderMYODStep(session);
      }
    }

    if (session.myodStep >= myodData.steps.length) {
      const customName = constructMYODName(session.myodData);
      const recipeLines = Object.keys(session.myodData)
        .map((k) => {
          const label = session.myodData[k].label;
          const prettyKey = k.replace('_', ' ').replace(/\b\w/g, (l) => l.toUpperCase());
          return `• **${prettyKey}:** ${label}`;
        })
        .join('\n');

      const embed = new EmbedBuilder()
        .setTitle('✨ Review Your Custom Drink')
        .setColor('#5865f2')
        .setDescription(`**Recipe:**\n${recipeLines}\n\n**Final Name:** ${customName}`);

      return this.#withCounter(
        { embeds: [embed], components: getMYODButtons(true) },
        'Your custom star-drink is ready!',
        'Want me to add this creation to your tray?'
      );
    }

    const step = myodData.steps[session.myodStep];
    const optionsText = step.options.map((opt, i) => `\`${i + 1}.\` ${opt.label}`).join('\n');
    const currentChoice = session.myodData[step.id]
      ? `\n\n*Current Selection: ${session.myodData[step.id].label}*`
      : '';

    const embed = new EmbedBuilder()
      .setTitle(`✨ MYOD: Step ${session.myodStep + 1}/${myodData.steps.length}`)
      .setDescription(`**${step.prompt}**\n\n${optionsText}${currentChoice}`)
      .setColor('#5865f2');

    return this.#withCounter(
      { embeds: [embed], components: getMYODButtons(false) },
      'Ooh, crafting a custom star-drink!',
      'Pick your favorite ingredients below~'
    );
  }

  async handleButton(interaction) {
    const session = this.#activeOrders.get(interaction.user.id);
    if (!session) {
      return interaction.reply({ content: '❌ Not your order tray!', flags: MessageFlags.Ephemeral });
    }

    const [, group, action, extra] = interaction.customId.split(':');

    // Modals must be shown immediately without deferUpdate()
    if (group === 'menu' && action === 'order_trigger') {
      const modal = new ModalBuilder().setCustomId('cafe:modal:order').setTitle('Add to Tray');
      const numInput = new TextInputBuilder()
        .setCustomId('item_number')
        .setLabel('Enter Item Number')
        .setStyle(TextInputStyle.Short)
        .setRequired(true);
      modal.addComponents(new ActionRowBuilder().addComponents(numInput));

      const items = menuLogic.getItemsForCategory(session.currentMenu);
      if (items.some((item) => item.prices)) {
        const sizeInput = new TextInputBuilder()
          .setCustomId('item_size')
          .setLabel('Size (S, M, L) - Leave blank if N/A')
          .setStyle(TextInputStyle.Short)
          .setRequired(false);
        modal.addComponents(new ActionRowBuilder().addComponents(sizeInput));
      }

      return interaction.showModal(modal);
    }

    if (group === 'myod' && action === 'choose') {
      const modal = new ModalBuilder().setCustomId('cafe:modal:myod').setTitle('Make Your Choice');
      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('myod_option_index')
            .setLabel('Enter Option Number')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
        )
      );
      return interaction.showModal(modal);
    }

    if (group === 'order' && action === 'checkout' && session.items.length === 0) {
      return interaction.reply({ content: 'Your tray is empty!', flags: MessageFlags.Ephemeral });
    }

    // Acknowledge immediately so PNG rendering/upload never hits the 3s timeout
    await interaction.deferUpdate();

    if (group === 'menu') {
      const categoryMap = {
        sig: 'sig',
        fancy: 'fancy',
        coolers: 'coolers',
        shakes: 'shakes_and_frappes',
        snacks: 'snacks',
        desserts: 'desserts',
        combos: 'combos',
      };
      session.currentMenu = categoryMap[action] || 'sig';
      session.currentPage = 1;
      return interaction.editReply(
        this.#withCounter(
          {
            embeds: [menuLogic.createMenuEmbed(session.currentMenu, session.currentPage)],
            components: menuLogic.getMenuButtons(),
          },
          'Take your time browsing the menu!',
          "Click 'Order Item' whenever you're ready."
        )
      );
    }

    if (group === 'nav') {
      if (action === 'next') {
        const totalPages = Math.ceil(menuLogic.getItemsForCategory(session.currentMenu).length / 5) || 1;
        if (session.currentPage < totalPages) session.currentPage++;
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [menuLogic.createMenuEmbed(session.currentMenu, session.currentPage)],
              components: menuLogic.getMenuButtons(),
            },
            'Take your time browsing the menu!',
            "Click 'Order Item' whenever you're ready."
          )
        );
      }

      if (action === 'prev') {
        if (session.currentPage > 1) session.currentPage--;
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [menuLogic.createMenuEmbed(session.currentMenu, session.currentPage)],
              components: menuLogic.getMenuButtons(),
            },
            'Take your time browsing the menu!',
            "Click 'Order Item' whenever you're ready."
          )
        );
      }

      if (action === 'next_menu' || action === 'prev_menu') {
        const currentIndex = menuLogic.MENU_ORDER.indexOf(session.currentMenu);
        let nextIndex = action === 'next_menu' ? currentIndex + 1 : currentIndex - 1;
        if (nextIndex >= menuLogic.MENU_ORDER.length) nextIndex = 0;
        if (nextIndex < 0) nextIndex = menuLogic.MENU_ORDER.length - 1;

        session.currentMenu = menuLogic.MENU_ORDER[nextIndex];
        session.currentPage = 1;
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [menuLogic.createMenuEmbed(session.currentMenu, session.currentPage)],
              components: menuLogic.getMenuButtons(),
            },
            'Take your time browsing the menu!',
            "Click 'Order Item' whenever you're ready."
          )
        );
      }

      if (action === 'back') {
        session.myodData = {};
        session.myodStep = 0;
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [createOrderEmbed(session.customer, session.items)],
              components: getOrderButtons(),
            },
            `Welcome back to the counter, ${session.displayName}!`,
            'What else can I get for you?'
          )
        );
      }
    }

    if (group === 'order') {
      if (action === 'cancel' || action === 'reset') {
        const embed = new EmbedBuilder()
          .setTitle(`${action.charAt(0).toUpperCase() + action.slice(1)} Order?`)
          .setDescription(`Are you sure you want to ${action} your order?`)
          .setColor('#e74c3c');
        return interaction.editReply(
          this.#withCounter(
            { embeds: [embed], components: getYesNoButtons(action) },
            `Hold on — ${action} your order?`,
            'Just want to be completely sure!'
          )
        );
      }

      if (action === 'checkout') {
        session.status = 'receipt';
        const embed = createOrderEmbed(session.customer, session.items).setDescription(
          '**Are you ready to confirm this order receipt?**'
        );
        return interaction.editReply(
          this.#withCounter(
            { embeds: [embed], components: getYesNoButtons('receipt') },
            "Let's double-check your order tray!",
            'Does everything look right to you?'
          )
        );
      }
    }

    if (group === 'confirm') {
      if (action === 'receipt') {
        if (extra === 'yes') {
          session.status = 'delivery';
          const embed = new EmbedBuilder()
            .setTitle('Delivery Type')
            .setDescription('Will this be Dine-In or Takeaway?')
            .setColor('#5865f2');
          return interaction.editReply(
            this.#withCounter(
              { embeds: [embed], components: getDeliveryButtons() },
              'Got it! How should I pack this up?',
              'Dine-In here or Takeaway to go?'
            )
          );
        }
        session.status = 'ordering';
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [createOrderEmbed(session.customer, session.items)],
              components: getOrderButtons(),
            },
            'No problem! Take another look.',
            'Add or tweak anything you like~'
          )
        );
      }

      if (action === 'cancel') {
        if (extra === 'yes') {
          this.#activeOrders.delete(session.customer.id);
          const cancelEmbed = new EmbedBuilder()
            .setTitle('Order Cancelled')
            .setColor('#e74c3c')
            .setDescription(`Order for <@${session.customer.id}> has been cancelled.`);
          return interaction.editReply(
            this.#withCounter(
              { content: '', embeds: [cancelEmbed], components: [] },
              'No worries at all, order cancelled!',
              "Come back whenever you're craving a treat!"
            )
          );
        }
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [createOrderEmbed(session.customer, session.items)],
              components: getOrderButtons(),
            },
            'Glad to keep your order going!',
            'What else can I grab for you?'
          )
        );
      }

      if (action === 'reset') {
        if (extra === 'yes') session.items = [];
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [createOrderEmbed(session.customer, session.items)],
              components: getOrderButtons(),
            },
            extra === 'yes' ? 'Fresh tray ready for you!' : 'Keeping your current tray!',
            'What would you like to order?'
          )
        );
      }
    }

    if (group === 'delivery') {
      session.deliveryType = action === 'dinein' ? 'Dine-In' : 'Takeaway';
      session.status = 'tip';
      const embed = new EmbedBuilder()
        .setTitle('Tip')
        .setDescription('Would you like to leave a tip for AXO?')
        .setColor('#5865f2');
      return interaction.editReply(
        this.#withCounter(
          { embeds: [embed], components: getTipButtons() },
          'Almost ready to send to the kitchen!',
          'Would you like to leave a tip today?'
        )
      );
    }

    if (group === 'tip') {
      session.tip = parseInt(action, 10) || 0;
      session.status = 'cooking';

      const { minTime, maxTime } = calculatePrepTime(session.items);
      await interaction.editReply(
        this.#withCounter(
          { embeds: [getCookingEmbed(minTime, maxTime)], components: [] },
          'Order sent straight to the kitchen!',
          'Hang tight, brewing it fresh for you~'
        )
      );

      const actualWaitMs = Math.floor(Math.random() * (maxTime - minTime + 1) + minTime) * 1000;

      setTimeout(async () => {
        const total = session.items.reduce((sum, item) => sum + item.price, 0) + session.tip;
        const finalEmbed = createOrderEmbed(session.customer, session.items, session.tip).addFields({
          name: 'Receipt Information',
          value: `- Ordered by <@${session.customer.id}>\n- Paid **$${total.toFixed(2)}**\n\n*Thank you for ordering!!! Have a nice day ^^*`,
        });

        await finalizeDelivery(
          interaction.client,
          session.customer,
          finalEmbed,
          session.deliveryType
        );

        await interaction
          .editReply(
            this.#withCounter(
              {
                content: `✅ **<@${session.customer.id}>, your order is ready and has been served!**`,
                embeds: [finalEmbed],
                components: [],
              },
              `Thank you for ordering, ${session.displayName}!`,
              'Enjoy your treat & have a starry day ^^'
            )
          )
          .catch(() => {});

        this.#activeOrders.delete(session.customer.id);
      }, actualWaitMs);
      return;
    }

    if (group === 'myod') {
      if (action === 'open') {
        session.myodData = {};
        session.myodStep = 0;
        session.myodDirection = 1;
        return interaction.editReply(this.#renderMYODStep(session));
      }

      if (action === 'prev') {
        session.myodDirection = -1;
        session.myodStep--;
        return interaction.editReply(this.#renderMYODStep(session));
      }

      if (action === 'confirm') {
        const customName = constructMYODName(session.myodData);
        let price = myodData.base_price || 5.0;
        for (const opt of Object.values(session.myodData)) {
          if (opt && opt.price) price += opt.price;
        }

        session.items.push({ name: `✨ ${customName}`, price, category: 'fancy' });
        session.myodData = {};
        session.myodStep = 0;
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [createOrderEmbed(session.customer, session.items)],
              components: getOrderButtons(),
            },
            `Added ${customName} to your tray!`,
            'Would you like anything else with that?'
          )
        );
      }

      if (action === 'reset') {
        session.myodData = {};
        session.myodStep = 0;
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [createOrderEmbed(session.customer, session.items)],
              components: getOrderButtons(),
            },
            'Custom drink cleared!',
            'What else would you like to order?'
          )
        );
      }
    }
  }

  async handleModal(interaction) {
    const session = this.#activeOrders.get(interaction.user.id);
    if (!session) {
      return interaction.reply({ content: 'Order session expired.', flags: MessageFlags.Ephemeral });
    }

    const [, , modalType] = interaction.customId.split(':');

    if (modalType === 'order') {
      const itemNum = parseInt(interaction.fields.getTextInputValue('item_number'), 10);

      let sizeInput = 'M';
      try {
        sizeInput = interaction.fields.getTextInputValue('item_size')?.trim().toUpperCase() || 'M';
      } catch {}

      const allItems = menuLogic.getItemsForCategory(session.currentMenu);
      const selectedItem = allItems[itemNum - 1];

      if (!selectedItem) {
        return interaction.reply({ content: '❌ Invalid item number!', flags: MessageFlags.Ephemeral });
      }

      await interaction.deferUpdate();

      let price;
      let finalName = selectedItem.name;

      if (selectedItem.prices) {
        const sizeMap = { S: 'S', M: 'M', L: 'L', SMALL: 'S', MEDIUM: 'M', LARGE: 'L' };
        const parsedSize = sizeMap[sizeInput] || 'M';
        price = Number(selectedItem.prices[parsedSize]) || 0;
        finalName = `[${parsedSize}] ${selectedItem.name}`;
      } else {
        price = Number(selectedItem.price) || 0;
      }

      session.items.push({ name: finalName, price, category: session.currentMenu });
      return interaction.editReply(
        this.#withCounter(
          {
            embeds: [createOrderEmbed(session.customer, session.items)],
            components: getOrderButtons(),
          },
          `Added ${finalName} to your tray!`,
          'Would you like anything else with that?'
        )
      );
    }

    if (modalType === 'myod') {
      const step = myodData.steps[session.myodStep];
      const index = parseInt(interaction.fields.getTextInputValue('myod_option_index'), 10) - 1;

      if (!step?.options[index]) {
        return interaction.reply({ content: '❌ Invalid option number!', flags: MessageFlags.Ephemeral });
      }

      await interaction.deferUpdate();

      session.myodData[step.id] = step.options[index];
      session.myodDirection = 1;
      session.myodStep++;
      return interaction.editReply(this.#renderMYODStep(session));
    }
  }
}