import { joinCategorizeAnswer } from '@/functions/src/shared/quizCategorize';
import type { QuizQuestion } from '@/types';

const LITERAL = 'Literal';
const FIGURATIVE = 'Figurative';

export const categorizeFixtureQuestion = (): QuizQuestion => ({
  id: 'q-categorize',
  type: 'Categorize',
  text: 'Sort each sentence. Leave out the card that is not a sentence.',
  timeLimit: 0,
  points: 3,
  allowPartialCredit: true,
  categories: [LITERAL, FIGURATIVE],
  correctAnswer: joinCategorizeAnswer([
    { card: 'The dog ran across the yard.', category: LITERAL },
    { card: 'The wind whispered through the trees.', category: FIGURATIVE },
    { card: 'Water boiled in the pot.', category: LITERAL },
    { card: 'His backpack weighed a ton.', category: FIGURATIVE },
    { card: 'She read two books last week.', category: LITERAL },
    { card: 'The classroom was a zoo.', category: FIGURATIVE },
    { card: 'under the big tree', category: '' },
  ]),
  incorrectAnswers: [],
});
