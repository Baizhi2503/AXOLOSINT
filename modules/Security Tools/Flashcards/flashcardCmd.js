import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
} from 'discord.js';
import crypto from 'crypto';

const SESSION_TTL_MS = 15 * 60 * 1000;

export class FlashcardCommand {
  #db;
  #sessions = new Map();

  constructor(db) {
    this.#db = db;
    this.cooldown = 3;

    this.data = new SlashCommandBuilder()
      .setName('flashcard')
      .setDescription('Open your interactive study menu in DMs');
  }

  #createSession(userId, courses) {
    const sessionId = crypto.randomBytes(6).toString('hex');
    const session = {
      id: sessionId,
      userId,
      courses,
      selectedCourse: null,
      modules: [],
      progressMap: new Map(), // deckSlug -> Set(cardId)
      activeModule: null,
      cards: [],
      index: 0,
      flipped: false,
      mode: 'course_menu', // 'course_menu' | 'module_menu' | 'study' | 'quiz' | 'results'
      masteredSet: new Set(),
      dirtyMastery: false,
      // Quiz state
      quizQuestions: [],
      quizIndex: 0,
      disabledOptions: new Set(),
      consecutiveWrong: 0,
      flaggedStruggleCards: new Map(),
      lastFeedback: null,
      timeout: null,
    };

    this.#refreshSessionTimeout(session);
    this.#sessions.set(sessionId, session);
    return session;
  }

  #refreshSessionTimeout(session) {
    if (session.timeout) clearTimeout(session.timeout);
    session.timeout = setTimeout(async () => {
      await this.#persistProgress(session);
      this.#sessions.delete(session.id);
    }, SESSION_TTL_MS);
  }

  async #persistProgress(session) {
    if (!session.activeModule || !session.dirtyMastery) return;

    await this.#db.collection('user_progress').updateOne(
      { userId: session.userId, deckSlug: session.activeModule.slug },
      {
        $set: {
          masteredCardIds: [...session.masteredSet],
          lastStudiedAt: new Date(),
        },
        $setOnInsert: {
          userId: session.userId,
          deckSlug: session.activeModule.slug,
        },
      },
      { upsert: true }
    );

    session.progressMap.set(session.activeModule.slug, new Set(session.masteredSet));
    session.dirtyMastery = false;
  }

  #finishButton(sessionId) {
    return new ButtonBuilder()
      .setCustomId(`flashcard:finish:${sessionId}`)
      .setLabel('Finish')
      .setEmoji('🛑')
      .setStyle(ButtonStyle.Danger);
  }

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const courses = await this.#db.collection('courses').find({}).toArray();
    if (!courses.length) {
      await interaction.editReply({
        content: '📭 No courses have been added yet.',
      });
      return;
    }

    const session = this.#createSession(interaction.user.id, courses);
    const menuPayload = this.#buildCourseMenuView(session);

    try {
      await interaction.user.send(menuPayload);
      await interaction.editReply({
        content: '📩 **Check your DMs!** Make sure your DMs are turned on!',
      });
    } catch {
      this.#sessions.delete(session.id);
      if (session.timeout) clearTimeout(session.timeout);
      await interaction.editReply({
        content: '❌ I couldn’t DM you! Please **turn on your DMs** for this server and run `/flashcard` again.',
      });
    }
  }

  async handleSelectMenu(interaction) {
    const [, action, sessionId] = interaction.customId.split(':');
    const session = this.#sessions.get(sessionId);

    if (!session) {
      await this.#handleExpired(interaction);
      return;
    }

    await interaction.deferUpdate();
    this.#refreshSessionTimeout(session);
    const selectedSlug = interaction.values[0];

    if (action === 'select_course') {
      await this.#persistProgress(session);
      const course = session.courses.find((c) => c.slug === selectedSlug);
      const modules = await this.#db
        .collection('decks')
        .find({ courseSlug: selectedSlug })
        .toArray();

      const progressDocs = await this.#db
        .collection('user_progress')
        .find({ userId: session.userId, deckSlug: { $in: modules.map((m) => m.slug) } })
        .toArray();

      session.progressMap.clear();
      for (const doc of progressDocs) {
        session.progressMap.set(doc.deckSlug, new Set((doc.masteredCardIds || []).map(String)));
      }

      session.selectedCourse = course;
      session.modules = modules;
      session.mode = 'module_menu';

      await interaction.editReply(this.#buildModuleMenuView(session));
      return;
    }

    if (action === 'select_module') {
      await this.#persistProgress(session);
      const mod = session.modules.find((m) => m.slug === selectedSlug);
      const cards = await this.#db.collection('cards').find({ deckSlug: selectedSlug }).toArray();
      const quizPool = await this.#db.collection('quiz_questions').find({ deckSlug: selectedSlug }).toArray();

      if (!cards.length) {
        await interaction.followUp({
          content: `📭 **${mod?.title || 'This module'}** has no flashcards yet.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      session.activeModule = mod;
      session.cards = cards;
      session.quizPool = quizPool;
      session.index = 0;
      session.flipped = false;
      session.mode = 'study';
      session.masteredSet = new Set(session.progressMap.get(selectedSlug) || []);
      session.dirtyMastery = false;

      await interaction.editReply(this.#buildStudyView(session));
    }
  }

  async handleButton(interaction) {
    const [, action, sessionId, extra] = interaction.customId.split(':');
    const session = this.#sessions.get(sessionId);

    if (!session) {
      await this.#handleExpired(interaction);
      return;
    }

    this.#refreshSessionTimeout(session);

    // --- FINISH SESSION ---
    if (action === 'finish') {
      await this.#persistProgress(session);
      if (session.timeout) clearTimeout(session.timeout);
      this.#sessions.delete(session.id);

      const embed = new EmbedBuilder()
        .setColor('#00e5a0')
        .setAuthor({ name: 'AXOLOSINT • Study Session Ended' })
        .setTitle('Session Finished')
        .setDescription('Your study progress has been saved. Run `/flashcard` anytime you want to jump back in!')
        .setFooter({ text: 'AXOLOSINT • Study Module' })
        .setTimestamp();

      await interaction.update({ embeds: [embed], components: [] });
      return;
    }

    if (action === 'back_courses') {
      await this.#persistProgress(session);
      session.mode = 'course_menu';
      await interaction.update(this.#buildCourseMenuView(session));
      return;
    }

    if (action === 'back_modules') {
      await this.#persistProgress(session);
      session.mode = 'module_menu';
      await interaction.update(this.#buildModuleMenuView(session));
      return;
    }

    // --- STUDY MODE ---
    if (session.mode === 'study') {
      if (action === 'flip') {
        session.flipped = !session.flipped;
      } else if (action === 'prev') {
        session.index = (session.index - 1 + session.cards.length) % session.cards.length;
        session.flipped = false;
      } else if (action === 'next') {
        session.index = (session.index + 1) % session.cards.length;
        session.flipped = false;
      } else if (action === 'master') {
        const cardId = String(session.cards[session.index]._id);
        if (session.masteredSet.has(cardId)) {
          session.masteredSet.delete(cardId);
        } else {
          session.masteredSet.add(cardId);
        }
        session.dirtyMastery = true;
      } else if (action === 'start_quiz') {
        await this.#persistProgress(session);
        this.#initQuiz(session);
        await interaction.update(this.#buildQuizView(session));
        return;
      }

      await interaction.update(this.#buildStudyView(session));
      return;
    }

    // --- QUIZ MODE ---
    if (session.mode === 'quiz' && action === 'answer') {
      const chosenIdx = Number(extra);
      const currentQ = session.quizQuestions[session.quizIndex];

      if (chosenIdx === currentQ.correctIndex) {
        session.quizIndex += 1;
        session.disabledOptions.clear();
        session.consecutiveWrong = 0;
        session.lastFeedback = null;

        if (session.quizIndex >= session.quizQuestions.length) {
          session.mode = 'results';
          await interaction.update(await this.#buildResultsView(session, interaction.client));
        } else {
          await interaction.update(this.#buildQuizView(session));
        }
      } else {
        session.disabledOptions.add(chosenIdx);
        session.consecutiveWrong += 1;
        session.lastFeedback = `❌ **Not quite!** Try picking another option.`;

        if (session.consecutiveWrong >= 2) {
          session.flaggedStruggleCards.set(String(currentQ.card._id), currentQ.card);
        }

        await interaction.update(this.#buildQuizView(session));
      }
    }
  }

  async #handleExpired(interaction) {
    try {
      const disabledRows = interaction.message.components.map((row) =>
        new ActionRowBuilder().addComponents(
          row.components.map((comp) =>
            comp.data.type === 2
              ? ButtonBuilder.from(comp).setDisabled(true)
              : StringSelectMenuBuilder.from(comp).setDisabled(true)
          )
        )
      );
      await interaction.update({ components: disabledRows });
    } catch {
      // Ignore if message cannot be edited
    }
    await interaction.followUp({
      content: '⏳ This study session expired due to inactivity. Run `/flashcard` in the server to open a fresh menu!',
      flags: MessageFlags.Ephemeral,
    });
  }

  // --- VIEWS ---

  #buildCourseMenuView(session) {
    const embed = new EmbedBuilder()
      .setColor('#5865f2')
      .setAuthor({ name: 'AXOLOSINT • Course Catalog' })
      .setTitle('Select a Course')
      .setDescription('Choose a course below to view its modules and track your mastered flashcards.')
      .setFooter({ text: 'AXOLOSINT • Study Module' })
      .setTimestamp();

    const menu = new StringSelectMenuBuilder()
      .setCustomId(`flashcard:select_course:${session.id}`)
      .setPlaceholder('Choose a course...')
      .addOptions(
        session.courses.slice(0, 25).map((c) => ({
          label: c.title,
          description: (c.description || 'Open course modules').slice(0, 100),
          value: c.slug,
        }))
      );

    const actionRow = new ActionRowBuilder().addComponents(this.#finishButton(session.id));

    return {
      embeds: [embed],
      components: [new ActionRowBuilder().addComponents(menu), actionRow],
    };
  }

  #buildModuleMenuView(session) {
    const moduleLines = session.modules.length
      ? session.modules
          .map((m) => {
            const masteredCount = session.progressMap.get(m.slug)?.size ?? 0;
            const total = m.cardCount ?? '?';
            const badge = masteredCount > 0 && masteredCount === total ? '✅' : '📘';
            return `${badge} **${m.title}** — \`${masteredCount}/${total} mastered\``;
          })
          .join('\n')
      : '*No modules available in this course yet.*';

    const embed = new EmbedBuilder()
      .setColor('#5865f2')
      .setAuthor({ name: `${session.selectedCourse.title} • Modules` })
      .setTitle('Select a Module to Study')
      .setDescription(`${moduleLines}\n\n*You can revisit any module anytime, even after mastering all cards.*`)
      .setFooter({ text: 'AXOLOSINT • Study Module' })
      .setTimestamp();

    const components = [];

    if (session.modules.length > 0) {
      const menu = new StringSelectMenuBuilder()
        .setCustomId(`flashcard:select_module:${session.id}`)
        .setPlaceholder('Choose a module...')
        .addOptions(
          session.modules.slice(0, 25).map((m) => {
            const masteredCount = session.progressMap.get(m.slug)?.size ?? 0;
            const total = m.cardCount ?? '?';
            return {
              label: m.title,
              description: `${masteredCount}/${total} mastered • ${(m.description || '').slice(0, 70)}`,
              value: m.slug,
            };
          })
        );
      components.push(new ActionRowBuilder().addComponents(menu));
    }

    const navRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`flashcard:back_courses:${session.id}`)
        .setLabel('All Courses')
        .setEmoji('↩️')
        .setStyle(ButtonStyle.Secondary),
      this.#finishButton(session.id)
    );
    components.push(navRow);

    return { embeds: [embed], components };
  }

  #buildStudyView(session) {
    const card = session.cards[session.index];
    const isMastered = session.masteredSet.has(String(card._id));

    const heading = card.heading || card.front || 'Flashcard';
    const bodyText = session.flipped
      ? `${card.back}${card.explanation ? `\n\n> 💡 *${card.explanation}*` : ''}`
      : card.front;

    const embed = new EmbedBuilder()
      .setColor(session.flipped ? '#00e5a0' : '#5865f2')
      .setAuthor({
        name: `${session.activeModule.title} • Page ${session.index + 1}/${session.cards.length}`,
      })
      .setTitle(heading)
      .setDescription(bodyText)
      .setFooter({
        text: `${isMastered ? '✅ Mastered' : '⬜ Unmastered'} (${session.masteredSet.size}/${session.cards.length} mastered)`,
      })
      .setTimestamp();

    const row1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`flashcard:prev:${session.id}`)
        .setLabel('Prev')
        .setEmoji('⬅️')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`flashcard:flip:${session.id}`)
        .setLabel(session.flipped ? 'Show Front' : 'Flip Card')
        .setEmoji('🔄')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`flashcard:next:${session.id}`)
        .setLabel('Next')
        .setEmoji('➡️')
        .setStyle(ButtonStyle.Secondary)
    );

    const row2 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`flashcard:master:${session.id}`)
        .setLabel(isMastered ? 'Mastered' : 'Mark Mastered')
        .setEmoji(isMastered ? '✅' : '☑️')
        .setStyle(isMastered ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`flashcard:start_quiz:${session.id}`)
        .setLabel('Start Quiz')
        .setEmoji('📝')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`flashcard:back_modules:${session.id}`)
        .setLabel('Modules')
        .setEmoji('↩️')
        .setStyle(ButtonStyle.Secondary),
      this.#finishButton(session.id)
    );

    return { embeds: [embed], components: [row1, row2] };
  }

  #initQuiz(session) {
    session.mode = 'quiz';

    const hasDedicatedPool = Array.isArray(session.quizPool) && session.quizPool.length > 0;
    const pool = hasDedicatedPool ? session.quizPool : session.cards;
    const targetCount = Math.min(pool.length, Math.floor(Math.random() * 6) + 5); // 5..10
    const selected = [...pool].sort(() => Math.random() - 0.5).slice(0, targetCount);

    const allAnswers = pool.map((item) => (hasDedicatedPool ? item.answer : item.back));

    session.quizQuestions = selected.map((item) => {
      const correctAnswer = hasDedicatedPool ? item.answer : item.back;
      const questionText = hasDedicatedPool ? item.question : item.front;

      let wrongs = Array.isArray(item.distractors) ? [...item.distractors] : [];
      if (wrongs.length < 3) {
        const fallback = allAnswers
          .filter((ans) => ans && ans !== correctAnswer && !wrongs.includes(ans))
          .sort(() => Math.random() - 0.5);
        wrongs = [...wrongs, ...fallback].slice(0, 3);
      } else {
        wrongs = wrongs.slice(0, 3);
      }

      const options = [correctAnswer, ...wrongs].sort(() => Math.random() - 0.5);
      return {
        card: {
          _id: item._id,
          heading: item.heading || questionText,
          front: questionText,
          back: correctAnswer,
          explanation: item.explanation,
        },
        options,
        correctIndex: options.indexOf(correctAnswer),
      };
    });

    session.quizIndex = 0;
    session.disabledOptions.clear();
    session.consecutiveWrong = 0;
    session.flaggedStruggleCards.clear();
    session.lastFeedback = null;
  }

  #buildQuizView(session) {
    const q = session.quizQuestions[session.quizIndex];
    const labels = ['A', 'B', 'C', 'D'];

    const optionsText = q.options
      .map((opt, idx) =>
        session.disabledOptions.has(idx)
          ? `~~**${labels[idx]}.** ${opt}~~ ❌`
          : `**${labels[idx]}.** ${opt}`
      )
      .join('\n\n');

    const feedbackBlock = session.lastFeedback ? `\n\n${session.lastFeedback}` : '';

    const embed = new EmbedBuilder()
      .setColor(session.lastFeedback ? '#ff4d6d' : '#ff9f1c')
      .setAuthor({
        name: `${session.activeModule.title} • Quiz ${session.quizIndex + 1}/${session.quizQuestions.length}`,
      })
      .setTitle(q.card.heading || q.card.front)
      .setDescription(`${q.card.front}\n\n${optionsText}${feedbackBlock}`)
      .setFooter({ text: 'Select the right answer to continue' })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      q.options.map((_, idx) => {
        const isDisabled = session.disabledOptions.has(idx);
        return new ButtonBuilder()
          .setCustomId(`flashcard:answer:${session.id}:${idx}`)
          .setLabel(labels[idx])
          .setStyle(isDisabled ? ButtonStyle.Danger : ButtonStyle.Primary)
          .setDisabled(isDisabled);
      })
    );

    const navRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`flashcard:back_modules:${session.id}`)
        .setLabel('Abort Quiz')
        .setEmoji('↩️')
        .setStyle(ButtonStyle.Secondary),
      this.#finishButton(session.id)
    );

    return { embeds: [embed], components: [row, navRow] };
  }

  async #buildResultsView(session, client = null) {
    const flagged = [...session.flaggedStruggleCards.values()];
    const guildId = process.env.GUILD_ID;
    let rewardBanner = '';

    if (client?.profileService && guildId) {
      const profile = await client.profileService.getOrCreateProfile(guildId, session.userId);
      const hasStamina = profile.stamina >= 25;

      const intellectGain = hasStamina
        ? Math.round((3.5 + Math.random() * 1.5) * 10) / 10
        : 1.0;
      const charmGain = hasStamina
        ? Math.round((3.0 + Math.random() * 2.0) * 10) / 10
        : 1.0;

      if (hasStamina) {
        await client.profileService.modifyVitals(guildId, session.userId, {
          staminaDelta: -25,
          reason: 'Flashcard Study Session',
        });
      }

      await client.profileService.adjustStats(
        guildId,
        session.userId,
        { intellect: intellectGain, charm: charmGain },
        `Flashcard Quiz (${session.activeModule.title})`
      );

      rewardBanner = hasStamina
        ? `\n\n🧠 **Study Mastery Bonus:** \`+${intellectGain.toFixed(1)} INTELLECT\`, \`+${charmGain.toFixed(1)} CHARM\` (\`-25 Stamina\`)`
        : `\n\n⚡ **Low Stamina Study Bonus:** \`+${intellectGain.toFixed(1)} INTELLECT\`, \`+${charmGain.toFixed(1)} CHARM\` *(Replenish stamina at /cafe for full +5.0 boosts!)*`;
    }

    const description =
      (flagged.length === 0
        ? `🎉 You cleared every card in **${session.activeModule.title}** without getting stuck twice in a row!`
        : `Here are the flashcards you missed **twice in a row**—worth a quick review:\n\n` +
          flagged
            .map(
              (c) =>
                `**${c.heading || c.front}**\n${c.back}${
                  c.explanation ? `\n> 💡 *${c.explanation}*` : ''
                }`
            )
            .join('\n\n')) + rewardBanner;

    const embed = new EmbedBuilder()
      .setColor(flagged.length === 0 ? '#00e5a0' : '#ffbe0b')
      .setAuthor({ name: `${session.activeModule.title} • Review Complete` })
      .setTitle(flagged.length === 0 ? 'Module Completed Cleanly' : 'Cards to Revisit')
      .setDescription(description)
      .setFooter({ text: 'AXOLOSINT • Study Module' })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`flashcard:back_modules:${session.id}`)
        .setLabel('Back to Modules')
        .setEmoji('📚')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`flashcard:back_courses:${session.id}`)
        .setLabel('All Courses')
        .setEmoji('↩️')
        .setStyle(ButtonStyle.Secondary),
      this.#finishButton(session.id)
    );

    const navRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`flashcard:back_modules:${session.id}`)
        .setLabel('Abort Quiz')
        .setEmoji('↩️')
        .setStyle(ButtonStyle.Secondary),
      this.#finishButton(session.id)
    );

    return { embeds: [embed], components: [row, navRow] };
  }
}

export class FlashcardBackupCommand {
  #db;

  constructor(db) {
    this.#db = db;
    this.cooldown = 10;
    this.data = new SlashCommandBuilder()
      .setName('flashcard-backup')
      .setDescription('Export all user flashcard progress to a JSON backup file')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);
  }

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const progressDocs = await this.#db.collection('user_progress').find({}).toArray();
    const jsonString = JSON.stringify(progressDocs, null, 2);
    const file = new AttachmentBuilder(Buffer.from(jsonString, 'utf-8'), {
      name: `axo-flashcard-progress-${new Date().toISOString().slice(0, 10)}.json`,
    });

    await interaction.editReply({
      content: `📦 Exported **${progressDocs.length}** user progress record(s).`,
      files: [file],
    });
  }
}