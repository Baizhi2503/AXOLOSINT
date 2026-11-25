import 'dotenv/config';
import { DatabaseManager } from '../core/database.js';
import { mod2 } from './data/mod2.js';
import { mod3 } from './data/mod3.js';
import { mod4 } from './data/mod4.js';
import { mod5 } from './data/mod5.js';
import { mod6 } from './data/mod6.js';
import { mod7 } from './data/mod7.js';

const course = {
  slug: 'pre-security',
  title: 'Pre-Security',
  description: 'Computer fundamentals, operating systems, software, networking, web architecture, and security defenses.',
};

const modules = [mod2, mod3, mod4, mod5, mod6, mod7];

async function seedAll() {
  const dbManager = new DatabaseManager(process.env.MONGO_URI);
  const db = await dbManager.connect();

  await db.collection('quiz_questions').createIndex({ deckSlug: 1 });

  await db.collection('courses').updateOne(
    { slug: course.slug },
    { $set: course },
    { upsert: true }
  );

  let totalCards = 0;
  let totalQuiz = 0;

  await db.collection('decks').deleteOne({ slug: 'common-ports' });
  await db.collection('cards').deleteMany({ deckSlug: 'common-ports' });
  await db.collection('quiz_questions').deleteMany({ deckSlug: 'common-ports' });
  await db.collection('user_progress').deleteMany({ deckSlug: 'common-ports' });

  for (const mod of modules) {
    await db.collection('decks').updateOne(
      { slug: mod.deck.slug },
      { $set: { ...mod.deck, cardCount: mod.cards.length } },
      { upsert: true }
    );

    await db.collection('cards').deleteMany({ deckSlug: mod.deck.slug });
    await db.collection('cards').insertMany(
      mod.cards.map((c) => ({ ...c, deckSlug: mod.deck.slug }))
    );

    await db.collection('quiz_questions').deleteMany({ deckSlug: mod.deck.slug });
    await db.collection('quiz_questions').insertMany(
      mod.quiz.map((q) => ({ ...q, deckSlug: mod.deck.slug }))
    );

    totalCards += mod.cards.length;
    totalQuiz += mod.quiz.length;
    console.log(`Seeded [${mod.deck.title}]: ${mod.cards.length} flashcards, ${mod.quiz.length} quiz questions.`);
  }

  console.log(`\nDone! Seeded "${course.title}" with ${modules.length} modules (${totalCards} flashcards, ${totalQuiz} quiz questions).`);
  await dbManager.close();
}

seedAll();