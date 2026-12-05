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
import { formatAX, formatAXPlain } from '../../../core/emojis.js';
import { round1 } from '../../RPG/Profile/profileService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const myodData = JSON.parse(fs.readFileSync(path.join(__dirname, 'myod_data.json'), 'utf-8'));

const MAX_ACTIVE_ORDERS_PER_USER = 3;
const ORDER_IDLE_TTL_MS = 15 * 60 * 1000;

export class CafeCommand {
  #activeOrders = new Map();
  #kitchenQueue = [];
  #ticketCounter = 100;

  constructor() {
    this.cooldown = 5;
    this.data = new SlashCommandBuilder()
      .setName('cafe')
      .setDescription("Open AXO's Star-View Cafe order terminal")
      .addUserOption((opt) =>
        opt.setName('customer').setDescription('Member ordering (defaults to you)')
      );
  }

  #generateOrderId() {
    this.#ticketCounter += 1;
    return String(this.#ticketCounter);
  }

  #countUserOrders(userId) {
    let count = 0;
    for (const session of this.#activeOrders.values()) {
      if (session.customer.id === userId) count++;
    }
    return count;
  }

  #refreshIdleTimeout(session) {
    if (session.idleTimer) clearTimeout(session.idleTimer);
    if (session.status === 'cooking') return;

    session.idleTimer = setTimeout(() => {
      this.#activeOrders.delete(session.orderId);
    }, ORDER_IDLE_TTL_MS);
  }

  #destroySession(orderId) {
    const session = this.#activeOrders.get(orderId);
    if (session?.idleTimer) clearTimeout(session.idleTimer);
    this.#activeOrders.delete(orderId);
    this.#kitchenQueue = this.#kitchenQueue.filter((id) => id !== orderId);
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

  async #calculateBill(client, guildId, userId, items, tip = 0) {
    const subtotal = round1(items.reduce((sum, item) => sum + Number(item.price || 0), 0));
    const cleanTip = round1(Number(tip || 0));

    let discountPct = 0;
    let wallet = 0;

    if (client?.profileService && guildId) {
      const { profile, perks } = await client.profileService.getMemberPerks(guildId, userId);
      discountPct = perks?.cafeDiscountPct || 0;
      wallet = profile.wallet;
    }

    const discountAmount = round1(subtotal * (discountPct / 100));
    const finalTotal = Math.max(0.5, round1(subtotal - discountAmount + cleanTip));

    return {
      subtotal,
      discountPct,
      discountAmount,
      tip: cleanTip,
      finalTotal,
      wallet,
    };
  }

  async execute(interaction) {
    const customer = interaction.options.getUser('customer') || interaction.user;

    if (customer.id !== interaction.user.id) {
      const modRoleId = process.env.MODERATOR_ROLE_ID;
      if (!modRoleId || !interaction.member?.roles?.cache?.has(modRoleId)) {
        return interaction.reply({
          content: 'Only moderators can open a Cafe ticket on behalf of another member.',
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    if (this.#countUserOrders(customer.id) >= MAX_ACTIVE_ORDERS_PER_USER) {
      return interaction.reply({
        content: `⚠️ **${customer.username}** already has **${MAX_ACTIVE_ORDERS_PER_USER}** active tickets open! Finish or cancel an existing order first.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    const dineInId = process.env.DINE_IN_CHANNEL_ID;
    const cafeChannel =
      (dineInId ? await interaction.client.channels.fetch(dineInId).catch(() => null) : null) ||
      interaction.channel;

    const targetMember =
      customer.id === interaction.user.id
        ? interaction.member
        : await interaction.guild?.members.fetch(customer.id).catch(() => null);
    const displayName = targetMember?.displayName || customer.username;

    const orderId = this.#generateOrderId();
    const session = {
      orderId,
      guildId: interaction.guildId,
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
      paidAmount: 0,
      discountPct: 0,
      deliveryType: null,
      idleTimer: null,
      terminalMsg: null,
      client: interaction.client,
    };

    this.#activeOrders.set(orderId, session);
    this.#refreshIdleTimeout(session);

    const banner = renderCounterBanner(
      `Ticket #${orderId} • Welcome, ${displayName}!`,
      'What can I get started for you today?'
    );

    const terminalMsg = await cafeChannel.send({
      content: `☕ **Welcome to the Lounge, ${customer}!** (Ticket **#${orderId}**)`,
      embeds: [createOrderEmbed(customer, [], 0, orderId)],
      components: getOrderButtons(orderId),
      files: [banner],
    });

    session.terminalMsg = terminalMsg;

    if (cafeChannel.id === interaction.channelId) {
      await interaction.reply({
        content: `☕ Ticket **#${orderId}** is open above, ${customer}!`,
        flags: MessageFlags.Ephemeral,
      });
    } else {
      await interaction.reply({
        content: `☕ Ticket **#${orderId}** is ready in <#${cafeChannel.id}> — [Jump to Table](${terminalMsg.url})`,
        flags: MessageFlags.Ephemeral,
      });
    }
  }

  #renderMYODStep(session) {
    const { orderId } = session;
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
        .setTitle(`✨ Ticket #${orderId} • Review Your Custom Drink`)
        .setColor('#5865f2')
        .setDescription(`**Recipe:**\n${recipeLines}\n\n**Final Name:** ${customName}`);

      return this.#withCounter(
        { embeds: [embed], components: getMYODButtons(orderId, true) },
        `Ticket #${orderId} • Star-drink ready!`,
        'Want me to add this creation to your tray?'
      );
    }

    const step = myodData.steps[session.myodStep];
    const optionsText = step.options.map((opt, i) => `\`${i + 1}.\` ${opt.label}`).join('\n');
    const currentChoice = session.myodData[step.id]
      ? `\n\n*Current Selection: ${session.myodData[step.id].label}*`
      : '';

    const embed = new EmbedBuilder()
      .setTitle(`✨ Ticket #${orderId} • MYOD Step ${session.myodStep + 1}/${myodData.steps.length}`)
      .setDescription(`**${step.prompt}**\n\n${optionsText}${currentChoice}`)
      .setColor('#5865f2');

    return this.#withCounter(
      { embeds: [embed], components: getMYODButtons(orderId, false) },
      `Ticket #${orderId} • Custom drink!`,
      'Pick your favorite ingredients below~'
    );
  }

  async #enqueueAndCook(interaction, session) {
    const { orderId, guildId } = session;
    const bill = await this.#calculateBill(
      session.client,
      guildId,
      session.customer.id,
      session.items,
      session.tip
    );

    if (session.client?.profileService && guildId) {
      const spent = await session.client.profileService.spendCurrency(
        guildId,
        session.customer.id,
        bill.finalTotal
      );

      if (!spent.ok) {
        session.status = 'ordering';
        await interaction.editReply(
          this.#withCounter(
            {
              embeds: [createOrderEmbed(session.customer, session.items, 0, orderId)],
              components: getOrderButtons(orderId),
            },
            `Ticket #${orderId} • Insufficient AX$!`,
            `Need ${formatAXPlain(bill.finalTotal)} (Have ${formatAXPlain(spent.profile?.wallet ?? 0)})`
          )
        );
        await interaction.followUp({
          content: `❌ Insufficient funds! Your total (including tip${bill.discountPct > 0 ? ` and ${bill.discountPct}% Charm discount` : ''}) is **${formatAXPlain(bill.finalTotal)}**, but your wallet only has **${formatAXPlain(spent.profile?.wallet ?? 0)}**.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
    }

    session.paidAmount = bill.finalTotal;
    session.discountPct = bill.discountPct;
    session.status = 'cooking';
    if (session.idleTimer) clearTimeout(session.idleTimer);

    this.#kitchenQueue.push(orderId);
    const queuePosition = this.#kitchenQueue.indexOf(orderId) + 1;

    const { minTime, maxTime } = calculatePrepTime(session.items);
    const prepSeconds = Math.floor(Math.random() * (maxTime - minTime + 1) + minTime);
    const totalWaitMs = (prepSeconds + (queuePosition - 1) * 4) * 1000;

    await interaction.editReply(
      this.#withCounter(
        { embeds: [getCookingEmbed(orderId, queuePosition, minTime, maxTime)], components: [] },
        `Ticket #${orderId} • Queue #${queuePosition}`,
        `Charged ${formatAXPlain(bill.finalTotal)} • Brewing fresh~`
      )
    );

    setTimeout(async () => {
      if (!this.#activeOrders.has(orderId)) return;

      const discountNote =
        session.discountPct > 0 ? ` *(includes \`-${session.discountPct}%\` Charm discount)*` : '';

      const finalEmbed = createOrderEmbed(session.customer, session.items, session.tip, orderId).addFields({
        name: 'Receipt Information',
        value: `- Ticket **#${orderId}** • Ordered by <@${session.customer.id}>\n- Paid **${formatAXPlain(session.paidAmount)}**${discountNote}\n\n*Thank you for ordering!!! Have a nice day ^^*`,
      });

      await finalizeDelivery(
        session.client,
        session.customer,
        finalEmbed,
        session.deliveryType,
        guildId,
        session.items
      );

      const targetMsg = session.terminalMsg || interaction.message;
      if (targetMsg) {
        await targetMsg
          .edit(
            this.#withCounter(
              {
                content: `✅ **<@${session.customer.id}>, Ticket #${orderId} is ready and has been served!**`,
                embeds: [finalEmbed],
                components: [],
              },
              `Ticket #${orderId} Served!`,
              `Enjoy your treat, ${session.displayName} ^^`
            )
          )
          .catch(() => {});
      }

      this.#destroySession(orderId);
    }, totalWaitMs);
  }

  async handleButton(interaction) {
    const [, orderId, group, action, extra] = interaction.customId.split(':');
    const session = this.#activeOrders.get(orderId);

    if (!session) {
      return interaction.reply({
        content: `❌ Ticket **#${orderId}** has already closed or expired.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    if (session.customer.id !== interaction.user.id) {
      return interaction.reply({
        content: `❌ Ticket **#${orderId}** belongs to **${session.displayName}**!`,
        flags: MessageFlags.Ephemeral,
      });
    }

    this.#refreshIdleTimeout(session);

    if (group === 'menu' && action === 'order_trigger') {
      const modal = new ModalBuilder()
        .setCustomId(`cafe:${orderId}:modal:order`)
        .setTitle(`Ticket #${orderId} • Add to Tray`);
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
      const modal = new ModalBuilder()
        .setCustomId(`cafe:${orderId}:modal:myod`)
        .setTitle(`Ticket #${orderId} • Make Your Choice`);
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
            components: menuLogic.getMenuButtons(orderId),
          },
          `Ticket #${orderId} • Browsing menu!`,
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
              components: menuLogic.getMenuButtons(orderId),
            },
            `Ticket #${orderId} • Browsing menu!`,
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
              components: menuLogic.getMenuButtons(orderId),
            },
            `Ticket #${orderId} • Browsing menu!`,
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
              components: menuLogic.getMenuButtons(orderId),
            },
            `Ticket #${orderId} • Browsing menu!`,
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
              embeds: [createOrderEmbed(session.customer, session.items, 0, orderId)],
              components: getOrderButtons(orderId),
            },
            `Ticket #${orderId} • Back at counter!`,
            'What else can I get for you?'
          )
        );
      }
    }

    if (group === 'order') {
      if (action === 'cancel' || action === 'reset') {
        const embed = new EmbedBuilder()
          .setTitle(`Ticket #${orderId} • ${action.charAt(0).toUpperCase() + action.slice(1)} Order?`)
          .setDescription(`Are you sure you want to ${action} Ticket **#${orderId}**?`)
          .setColor('#e74c3c');
        return interaction.editReply(
          this.#withCounter(
            { embeds: [embed], components: getYesNoButtons(orderId, action) },
            `Ticket #${orderId} • ${action} order?`,
            'Just want to be completely sure!'
          )
        );
      }

      if (action === 'checkout') {
        const bill = await this.#calculateBill(
          session.client,
          session.guildId,
          session.customer.id,
          session.items,
          0
        );

        const discountLine =
          bill.discountPct > 0
            ? `\n**Charm Discount (\`${bill.discountPct}%\`):** -${formatAXPlain(bill.discountAmount)}`
            : '';

        session.status = 'receipt';
        const embed = createOrderEmbed(session.customer, session.items, 0, orderId).setDescription(
          [
            '**Are you ready to confirm this order receipt?**',
            `**Your Wallet:** ${formatAX(bill.wallet)}${discountLine}`,
            `**Amount Due (before tip):** **${formatAXPlain(bill.finalTotal)}**`,
          ].join('\n')
        );
        return interaction.editReply(
          this.#withCounter(
            { embeds: [embed], components: getYesNoButtons(orderId, 'receipt') },
            `Ticket #${orderId} • Total: ${formatAXPlain(bill.finalTotal)}`,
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
            .setTitle(`Ticket #${orderId} • Delivery Type`)
            .setDescription('Will this be Dine-In or Takeaway?')
            .setColor('#5865f2');
          return interaction.editReply(
            this.#withCounter(
              { embeds: [embed], components: getDeliveryButtons(orderId) },
              `Ticket #${orderId} • Packing up!`,
              'Dine-In here or Takeaway to go?'
            )
          );
        }
        session.status = 'ordering';
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [createOrderEmbed(session.customer, session.items, 0, orderId)],
              components: getOrderButtons(orderId),
            },
            `Ticket #${orderId} • No problem!`,
            'Add or tweak anything you like~'
          )
        );
      }

      if (action === 'cancel') {
        if (extra === 'yes') {
          this.#destroySession(orderId);
          const cancelEmbed = new EmbedBuilder()
            .setTitle(`Ticket #${orderId} • Order Cancelled`)
            .setColor('#e74c3c')
            .setDescription(`Ticket **#${orderId}** for <@${session.customer.id}> has been cancelled.`);
          return interaction.editReply(
            this.#withCounter(
              { content: '', embeds: [cancelEmbed], components: [] },
              `Ticket #${orderId} cancelled!`,
              "Come back whenever you're craving a treat!"
            )
          );
        }
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [createOrderEmbed(session.customer, session.items, 0, orderId)],
              components: getOrderButtons(orderId),
            },
            `Ticket #${orderId} • Still open!`,
            'What else can I grab for you?'
          )
        );
      }

      if (action === 'reset') {
        if (extra === 'yes') session.items = [];
        return interaction.editReply(
          this.#withCounter(
            {
              embeds: [createOrderEmbed(session.customer, session.items, 0, orderId)],
              components: getOrderButtons(orderId),
            },
            extra === 'yes' ? `Ticket #${orderId} • Tray cleared!` : `Ticket #${orderId} • Tray kept!`,
            'What would you like to order?'
          )
        );
      }
    }

    if (group === 'delivery') {
      session.deliveryType = action === 'dinein' ? 'Dine-In' : 'Takeaway';
      session.status = 'tip';
      const embed = new EmbedBuilder()
        .setTitle(`Ticket #${orderId} • Tip`)
        .setDescription('Would you like to leave a tip for AXO? (Deducted in `AX$` from your wallet)')
        .setColor('#5865f2');
      return interaction.editReply(
        this.#withCounter(
          { embeds: [embed], components: getTipButtons(orderId) },
          `Ticket #${orderId} • Almost ready!`,
          'Would you like to leave a tip today?'
        )
      );
    }

    if (group === 'tip') {
      session.tip = parseInt(action, 10) || 0;
      await this.#enqueueAndCook(interaction, session);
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
              embeds: [createOrderEmbed(session.customer, session.items, 0, orderId)],
              components: getOrderButtons(orderId),
            },
            `Added ${customName} to #${orderId}!`,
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
              embeds: [createOrderEmbed(session.customer, session.items, 0, orderId)],
              components: getOrderButtons(orderId),
            },
            `Ticket #${orderId} • Drink cleared!`,
            'What else would you like to order?'
          )
        );
      }
    }
  }

  async handleModal(interaction) {
    const [, orderId, , modalType] = interaction.customId.split(':');
    const session = this.#activeOrders.get(orderId);

    if (!session) {
      return interaction.reply({
        content: `Ticket **#${orderId}** expired or closed.`,
        flags: MessageFlags.Ephemeral,
      });
    }

    if (session.customer.id !== interaction.user.id) {
      return interaction.reply({
        content: `❌ Ticket **#${orderId}** belongs to **${session.displayName}**!`,
        flags: MessageFlags.Ephemeral,
      });
    }

    this.#refreshIdleTimeout(session);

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
            embeds: [createOrderEmbed(session.customer, session.items, 0, orderId)],
            components: getOrderButtons(orderId),
          },
          `Added ${finalName} to #${orderId}!`,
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