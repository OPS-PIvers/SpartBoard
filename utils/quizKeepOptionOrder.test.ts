import { describe, expect, it } from 'vitest';
import type { QuestionTranslation, QuizQuestion } from '@/types';
import { toPublicQuestion } from '@/hooks/useQuizSession';
import { shuffleQuestionForStudent } from '@/utils/quizShuffle';
import {
  inEditorOrder,
  keepsOptionOrder,
  permutationLike,
  withoutIncorrect,
} from '@/utils/quizChoiceRows';
import {
  paperChoiceOrder as clientChoiceOrder,
  paperGroupOrder as clientGroupOrder,
} from '@/utils/paperSheetPlan';
import {
  paperChoiceOrder as serverChoiceOrder,
  paperGroupOrder as serverGroupOrder,
} from '@/functions/src/paperBatchPlan';
import { inEditorOrder as serverInEditorOrder } from '@/functions/src/quizChoiceOrder';
import { publicQuestionFromKey } from '@/functions/src/subLaunchAssignment';
import { printedGroupQuiz } from '@/utils/paperPrintedVersions';

// Editor shows A. 2, B. 4, C. 6, D. All of the above; the key is 6.
const mc: QuizQuestion = {
  id: 'q-mc',
  timeLimit: 0,
  type: 'MC',
  text: 'Even numbers?',
  correctAnswer: '6',
  incorrectAnswers: ['2', '4', 'All of the above'],
  optionOrder: [1, 2, 0, 3],
  keepOptionOrder: true,
};
const editorOrder = ['2', '4', '6', 'All of the above'];

const ma: QuizQuestion = {
  id: 'q-ma',
  timeLimit: 0,
  type: 'MA',
  text: 'Pick the primes',
  correctAnswer: '3|5',
  incorrectAnswers: ['1', '4', 'None of these'],
  optionOrder: [2, 0, 3, 1, 4],
  keepOptionOrder: true,
};
const maOrder = ['1', '3', '4', '5', 'None of these'];

describe('keepOptionOrder helpers', () => {
  it('only applies to multiple choice and choose all', () => {
    expect(keepsOptionOrder(mc)).toBe(true);
    expect(keepsOptionOrder({ ...mc, keepOptionOrder: undefined })).toBe(false);
    expect(keepsOptionOrder({ ...mc, type: 'Ordering' })).toBe(false);
  });

  it('pairs duplicates in turn and puts unmatched options last', () => {
    expect(permutationLike(['a', 'b', 'a', 'c'], ['a', 'a', 'b'])).toEqual([
      0, 2, 1, 3,
    ]);
    expect(inEditorOrder(mc, ['All of the above', '6', '4', '2'])).toEqual(
      editorOrder
    );
  });

  it('drops a wrong option and keeps the rest in editor order', () => {
    const next = { ...mc, ...withoutIncorrect(mc, (t) => t === '4') };
    expect(inEditorOrder(next, ['6', '2', 'All of the above'])).toEqual([
      '2',
      '6',
      'All of the above',
    ]);
    expect(next.incorrectAnswers).toEqual(['2', 'All of the above']);
  });
});

describe('student device', () => {
  it('projects locked choices in editor order and flags them', () => {
    for (let i = 0; i < 20; i++) {
      const pub = toPublicQuestion(mc);
      expect(pub.choices).toEqual(editorOrder);
      expect(pub.keepOptionOrder).toBe(true);
      expect(toPublicQuestion(ma).choices).toEqual(maOrder);
    }
  });

  it('keeps translated choices aligned with the English ones', () => {
    const es: QuestionTranslation = {
      text: '¿Pares?',
      choices: ['6-es', '2-es', '4-es', 'Todos'],
    };
    const pub = toPublicQuestion(mc, { es });
    expect(pub.localized?.es.choices).toEqual([
      '2-es',
      '4-es',
      '6-es',
      'Todos',
    ]);
  });

  it('never re-shuffles a locked question per student', () => {
    const pub = toPublicQuestion(mc);
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      expect(shuffleQuestionForStudent(pub, seed).choices).toEqual(editorOrder);
    }
  });

  it('still shuffles a question without the lock', () => {
    const open = { ...mc, keepOptionOrder: undefined };
    const orders = new Set(
      Array.from({ length: 30 }, () => toPublicQuestion(open).choices?.join())
    );
    expect(orders.size).toBeGreaterThan(1);
    expect(toPublicQuestion(open).keepOptionOrder).toBeUndefined();
  });

  it('sub launches project the same order on the server', () => {
    const pub = publicQuestionFromKey(mc);
    expect(pub.choices).toEqual(editorOrder);
    expect(pub.keepOptionOrder).toBe(true);
    expect(publicQuestionFromKey(ma).choices).toEqual(maOrder);
  });
});

describe('paper', () => {
  it('letters a locked question in editor order, client and server alike', () => {
    expect(clientChoiceOrder(mc)).toEqual(editorOrder);
    expect(serverChoiceOrder(mc)).toEqual(editorOrder);
    expect(clientGroupOrder(ma)).toEqual(maOrder);
    expect(serverGroupOrder(ma)).toEqual(maOrder);
  });

  it('server editor order matches the client for odd shapes', () => {
    const shapes: QuizQuestion[] = [
      mc,
      ma,
      { ...mc, optionOrder: [9, 9, 9, 9] },
      { ...mc, correctAnswer: '' },
      { ...mc, incorrectAnswers: ['2', '2', 'All of the above'] },
    ];
    for (const q of shapes) {
      const options = [q.correctAnswer, ...q.incorrectAnswers];
      expect(serverInEditorOrder(q, options)).toEqual(
        inEditorOrder(q, options)
      );
    }
  });

  it('a group with fewer choices keeps the rest in editor order', () => {
    const quiz = {
      id: 'quiz',
      title: 'T',
      createdAt: 0,
      updatedAt: 0,
      questions: [mc],
    };
    const printed = printedGroupQuiz(
      quiz,
      { answerChoices: 'all' },
      {
        hiddenChoices: { [mc.id]: ['4'] },
      }
    );
    expect(clientChoiceOrder(printed.questions[0])).toEqual([
      '2',
      '6',
      'All of the above',
    ]);
  });
});
