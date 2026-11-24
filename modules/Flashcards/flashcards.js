import { BaseModule } from '../../core/module.js';
import { FlashcardCommand, FlashcardBackupCommand } from './flashcardCmd.js';

export default class FlashcardsModule extends BaseModule {
  constructor(db) {
    super('Flashcards');
    this.commands = [
      new FlashcardCommand(db),
      new FlashcardBackupCommand(db),
    ];
  }
}