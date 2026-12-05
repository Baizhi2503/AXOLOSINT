import { BaseModule } from '../../../core/module.js';
import { FlashcardCommand, FlashcardBackupCommand } from './flashcardCmd.js';

export default class FlashcardsModule extends BaseModule {
  constructor({ publicDb }) {
    super('Flashcards');
    this.commands = [
      new FlashcardCommand(publicDb),
      new FlashcardBackupCommand(publicDb),
    ];
  }
}