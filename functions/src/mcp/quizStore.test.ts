import { describe, expect, it } from 'vitest';
import { hashQuestionForTranslation } from '../quizTranslationHash';
import {
  bankTargetIndex,
  buildMetadata,
  clearSatisfiedNeedsKey,
  normalizeContent,
  reconcileQuestionOrder,
  tidyStructuredFields,
  toFriendlyQuestion,
  toStoredQuestion,
  type FriendlyQuestion,
  type StoredQuestion,
} from './quizStore';

let seq = 0;
const newId = () => `new-${(seq += 1)}`;
const store = (q: FriendlyQuestion, existing?: StoredQuestion) =>
  toStoredQuestion(q, 1, existing, newId);

describe('recorded prompts', () => {
  const audio = { driveFileId: 'f1', durationSec: 5, mimeType: 'audio/mp4' };
  const existing: StoredQuestion = {
    id: 'q1',
    timeLimit: 0,
    text: '',
    type: 'MC',
    correctAnswer: 'Paris',
    incorrectAnswers: ['Rome'],
    promptAudio: audio,
  };
  const input = {
    type: 'multiple_choice' as const,
    text: '',
    correct_answer: 'Paris',
    incorrect_answers: ['Rome'],
  };

  it('saves an empty prompt back and keeps the recording', () => {
    expect(store(input, existing).promptAudio).toEqual(audio);
    expect(() => store(input)).toThrow(/text is required/);
  });

  it('flags the recording so the model leaves the text empty', () => {
    expect(toFriendlyQuestion(existing).recorded_prompt).toBe(true);
  });
});

describe('toStoredQuestion', () => {
  it('drops the modified wording when the prompt is rewritten', () => {
    const existing: StoredQuestion = {
      id: 'q1',
      timeLimit: 0,
      text: 'Which planet is closest to the Sun?',
      type: 'MC',
      correctAnswer: 'Mercury',
      incorrectAnswers: ['Venus'],
      modifiedText: 'Which planet is nearest the Sun?',
    };
    const q = {
      type: 'multiple_choice' as const,
      correct_answer: 'Mercury',
      incorrect_answers: ['Venus', 'Mars'],
    };
    expect(
      store({ ...q, text: 'Which planet is closest to the Sun?' }, existing)
        .modifiedText
    ).toBe('Which planet is nearest the Sun?');
    expect(
      store({ ...q, text: 'Which planet is largest?' }, existing).modifiedText
    ).toBeUndefined();
  });

  it("keeps the teacher's printed lettering when an edit keeps the same options", () => {
    const existing: StoredQuestion = {
      id: 'q1',
      timeLimit: 0,
      text: 'Protien',
      type: 'MC',
      correctAnswer: 'Rennin',
      incorrectAnswers: ['Protease', 'Aribinose', 'mRNA'],
      optionOrder: [1, 2, 0, 3],
      paperOwnTest: true,
    };
    const edited = store(
      {
        type: 'multiple_choice',
        text: 'Protein',
        correct_answer: 'Rennin',
        incorrect_answers: ['mRNA', 'Protease', 'Aribinose'],
      },
      existing
    );
    const rows = [edited.correctAnswer, ...edited.incorrectAnswers];
    expect(edited.paperOwnTest).toBe(true);
    expect(edited.optionOrder?.map((i) => rows[i])).toEqual([
      'Protease',
      'Aribinose',
      'Rennin',
      'mRNA',
    ]);
    const changed = store(
      {
        type: 'multiple_choice',
        text: 'Protein',
        correct_answer: 'Rennin',
        incorrect_answers: ['Lipase', 'Aribinose', 'mRNA'],
      },
      existing
    );
    expect(changed.paperOwnTest).toBeUndefined();
  });

  it('stores fill_in_blank blanks as a multi-blank key and reads them back', () => {
    const stored = store({
      type: 'fill_in_blank',
      text: 'Roses are ___ and violets are ___.',
      blanks: [
        { answer: 'red' },
        { answer: 'blue', accepted_alternates: ['navy', ' '] },
      ],
      partial_credit: true,
    });
    expect(stored).toMatchObject({
      type: 'FIB',
      correctAnswer: 'red\u001Fblue',
      blankAlternates: [{ answers: [] }, { answers: ['navy'] }],
      allowPartialCredit: true,
    });
    expect(toFriendlyQuestion(stored)).toMatchObject({
      blanks: [
        { answer: 'red' },
        { answer: 'blue', accepted_alternates: ['navy'] },
      ],
      partial_credit: true,
    });
    expect(() =>
      store({
        type: 'fill_in_blank',
        text: '___ ___',
        blanks: [{ answer: 'a' }, { answer: ' ' }],
      })
    ).toThrow(/every fill_in_blank blank needs an answer/);
  });

  it('encodes every type in the client format', () => {
    expect(
      store({
        type: 'multiple_choice',
        text: 'Q',
        correct_answer: 'A',
        incorrect_answers: ['B', ' ', 'C'],
      })
    ).toMatchObject({
      type: 'MC',
      correctAnswer: 'A',
      incorrectAnswers: ['B', 'C'],
      timeLimit: 0,
    });
    expect(
      store({
        type: 'choose_all',
        text: 'Q',
        correct_answers: ['A', 'B'],
        incorrect_answers: ['C'],
        partial_credit: true,
      })
    ).toMatchObject({
      type: 'MA',
      correctAnswer: 'A|B',
      incorrectAnswers: ['C'],
      allowPartialCredit: true,
    });
    expect(
      store({
        type: 'matching',
        text: 'Q',
        pairs: [
          { term: 'a', match: '1' },
          { term: 'b', match: '2' },
        ],
        extra_matches: ['3'],
      })
    ).toMatchObject({
      type: 'Matching',
      correctAnswer: 'a:1|b:2',
      matchingDistractors: ['3'],
    });
    expect(
      store({ type: 'ordering', text: 'Q', items_in_order: ['x', 'y'] })
    ).toMatchObject({
      type: 'Ordering',
      correctAnswer: 'x|y',
    });
    expect(
      store({
        type: 'fill_in_blank',
        text: 'Q',
        correct_answer: 'cat',
        accepted_alternates: ['kitty'],
      })
    ).toMatchObject({
      type: 'FIB',
      correctAnswer: 'cat',
      alternateAnswers: ['kitty'],
    });
    expect(
      store({ type: 'free_response', text: 'Q', max_words: 50 })
    ).toMatchObject({
      type: 'free-response',
      correctAnswer: '',
      maxWords: 50,
    });
  });

  it('rejects answers the editor could not show or grade', () => {
    expect(() =>
      store({
        type: 'multiple_choice',
        text: 'Q',
        correct_answer: 'A',
        incorrect_answers: [],
      })
    ).toThrow();
    expect(() =>
      store({
        type: 'multiple_choice',
        text: 'Q',
        correct_answer: 'A',
        incorrect_answers: ['1', '2', '3', '4', '5'],
      })
    ).toThrow();
    expect(() =>
      store({ type: 'ordering', text: 'Q', items_in_order: ['a|b', 'c'] })
    ).toThrow();
    expect(() =>
      store({
        type: 'matching',
        text: 'Q',
        pairs: [
          { term: 'a:b', match: '1' },
          { term: 'c', match: '2' },
        ],
      })
    ).toThrow();
    expect(() => store({ type: 'fill_in_blank', text: 'Q' })).toThrow();
  });

  it('keeps answer pictures through an edit but drops them on a type change', () => {
    const existing: StoredQuestion = {
      id: 'q1',
      timeLimit: 30,
      text: 'Old',
      type: 'MC',
      correctAnswer: 'A',
      incorrectAnswers: ['B'],
      answerImages: [{ text: 'B', url: 'https://img/b' }],
    };
    const edited = store(
      {
        type: 'multiple_choice',
        text: 'New',
        correct_answer: 'A',
        incorrect_answers: ['B'],
      },
      existing
    );
    expect(edited.answerImages).toEqual(existing.answerImages);
    const retyped = store(
      { type: 'free_response', text: 'Now open' },
      existing
    );
    expect(retyped.answerImages).toBeUndefined();
  });

  it('keeps targets and rubric on an edited question but replaces its key', () => {
    const existing: StoredQuestion = {
      id: 'q1',
      timeLimit: 30,
      text: 'Old',
      type: 'MC',
      correctAnswer: 'A',
      incorrectAnswers: ['B'],
      optionOrder: [1, 0],
      targets: [{ id: 't1', kind: 'personal', label: 'T' }],
      rubricId: 'r1',
      needsKey: true,
    };
    const out = store(
      {
        type: 'multiple_choice',
        text: 'New',
        correct_answer: 'C',
        incorrect_answers: ['D'],
      },
      existing
    );
    expect(out).toMatchObject({
      id: 'q1',
      timeLimit: 30,
      text: 'New',
      correctAnswer: 'C',
      targets: [{ id: 't1' }],
      rubricId: 'r1',
    });
    expect(out.optionOrder).toBeUndefined();
    expect(out.needsKey).toBeUndefined();
    const retyped = store(
      { type: 'free_response', text: 'Now open' },
      existing
    );
    expect(retyped.rubricId).toBeUndefined();
    expect(retyped.targets).toEqual([
      { id: 't1', kind: 'personal', label: 'T' },
    ]);
  });

  it('round-trips through the tool format', () => {
    const inputs: FriendlyQuestion[] = [
      {
        type: 'multiple_choice',
        text: 'Q',
        correct_answer: 'A',
        incorrect_answers: ['B'],
      },
      {
        type: 'matching',
        text: 'M',
        pairs: [
          { term: 'a', match: 'x:y' },
          { term: 'b', match: '2' },
        ],
      },
      {
        type: 'choose_all',
        text: 'C',
        correct_answers: ['A', 'B'],
        incorrect_answers: ['C'],
      },
    ];
    for (const input of inputs) {
      const stored = store(input);
      const friendly: FriendlyQuestion = { ...toFriendlyQuestion(stored) };
      delete friendly.id;
      expect(friendly).toEqual(input);
    }
  });
});

describe('keep_choice_order', () => {
  const existing: StoredQuestion = {
    id: 'q1',
    timeLimit: 0,
    text: 'Even numbers?',
    type: 'MC',
    correctAnswer: '6',
    incorrectAnswers: ['2', '4', 'All of the above'],
    optionOrder: [1, 2, 0, 3],
    keepOptionOrder: true,
  };
  const mc = {
    type: 'multiple_choice' as const,
    text: 'Even numbers?',
    correct_answer: '6',
    incorrect_answers: ['2', '4', 'All of the above'],
  };

  it('reads back the lock and the order students see', () => {
    const out = toFriendlyQuestion(existing);
    expect(out.keep_choice_order).toBe(true);
    expect(out.choices_in_order).toEqual(['2', '4', '6', 'All of the above']);
  });

  it('keeps the lock and the saved order when an edit keeps the same choices', () => {
    const q = store(mc, existing);
    expect(q.keepOptionOrder).toBe(true);
    expect(q.optionOrder).toEqual([1, 2, 0, 3]);
  });

  it('sets the order from choices_in_order and can unlock', () => {
    const q = store(
      {
        ...mc,
        keep_choice_order: true,
        choices_in_order: ['All of the above', '6', '4', '2'],
      },
      undefined
    );
    expect(q.keepOptionOrder).toBe(true);
    expect(q.optionOrder).toEqual([3, 0, 2, 1]);
    expect(
      store({ ...mc, keep_choice_order: false }, existing).keepOptionOrder
    ).toBeUndefined();
  });

  it('needs choices_in_order to lock a new question', () => {
    expect(() => store({ ...mc, keep_choice_order: true }, undefined)).toThrow(
      /send choices_in_order/
    );
  });

  it('refuses a choices_in_order that is not the same choices', () => {
    expect(() =>
      store({ ...mc, choices_in_order: ['2', '4', '6'] }, existing)
    ).toThrow(/every choice exactly once/);
  });

  it('asks for the order when a locked question gets new choices', () => {
    expect(() =>
      store(
        { ...mc, incorrect_answers: ['2', '8', 'All of the above'] },
        existing
      )
    ).toThrow(/send choices_in_order/);
    const q = store(
      {
        ...mc,
        incorrect_answers: ['2', '8', 'All of the above'],
        choices_in_order: ['2', '8', '6', 'All of the above'],
      },
      existing
    );
    expect(q.optionOrder).toEqual([1, 2, 0, 3]);
  });

  it('drops the lock when the question stops being multiple choice', () => {
    const q = store(
      { type: 'fill_in_blank', text: 'Even: ___', correct_answer: '2' },
      existing
    );
    expect(q.keepOptionOrder).toBeUndefined();
  });
});

describe('metadata mirrors', () => {
  const q = (
    id: string,
    extra: Partial<StoredQuestion> = {}
  ): StoredQuestion => ({
    id,
    timeLimit: 0,
    text: `Question ${id}`,
    type: 'MC',
    correctAnswer: 'A',
    incorrectAnswers: ['B'],
    ...extra,
  });

  it('builds quiz metadata with search text, key counts and fresh translation staleness', () => {
    const q1 = q('1');
    const q2 = q('2', { correctAnswer: '', needsKey: true });
    const meta = buildMetadata(
      'quiz',
      {
        id: 'z',
        title: 'T',
        questions: [q1, q2],
        createdAt: 1,
        updatedAt: 2,
        language: 'en-US',
      },
      'file-1',
      {
        folderId: 'f1',
        order: 3,
        translations: {
          es: {
            sourceHashes: { '1': hashQuestionForTranslation(q1), '2': 'stale' },
          },
        },
      },
      { claudeEditedAt: 9 }
    );
    expect(meta).toMatchObject({
      id: 'z',
      driveFileId: 'file-1',
      questionCount: 2,
      searchText: 'question 1 question 2',
      needsKeyCount: 1,
      folderId: 'f1',
      order: 3,
      language: 'en-US',
      claudeEditedAt: 9,
      translations: { es: { staleCount: 1, questionCount: 2 } },
    });
    expect('sync' in meta).toBe(false);
  });

  it('keeps and grows the District library origin on every save', () => {
    const content = {
      id: 'z',
      title: 'T',
      questions: [q('1'), q('2', { districtItemId: 'item-b' })],
      bankSlots: [{ id: 's', districtItemId: 'item-c' }],
      createdAt: 1,
      updatedAt: 2,
    };
    const meta = buildMetadata(
      'quiz',
      content,
      'file-1',
      { districtOrigin: ['item-a'], districtLinkedItemId: 'item-a' },
      {}
    );
    expect(meta.districtOrigin).toEqual(['item-a', 'item-b', 'item-c']);
    expect(meta.districtLinkedItemId).toBe('item-a');
    const rewritten = buildMetadata(
      'quiz',
      { ...content, questions: [q('1')], bankSlots: [] },
      'file-1',
      { districtOrigin: ['item-a'] },
      {}
    );
    expect(rewritten.districtOrigin).toEqual(['item-a']);
    const plain = buildMetadata(
      'quiz',
      { ...content, questions: [q('1')], bankSlots: [] },
      'file-1',
      {},
      {}
    );
    expect('districtOrigin' in plain).toBe(false);
  });

  it('keeps a bank filed in its Quiz library folder', () => {
    const meta = buildMetadata(
      'bank',
      { id: 'b', title: 'B', questions: [q('1')], createdAt: 1, updatedAt: 2 },
      'file-1',
      { folderId: 'old', libraryFolderId: 'lib-1' },
      {}
    );
    expect(meta).toMatchObject({ folderId: 'old', libraryFolderId: 'lib-1' });
  });

  it('indexes bank targets with bank-level tags inherited once per question', () => {
    const index = bankTargetIndex({
      questions: [
        q('1', { targets: [{ id: 'a', kind: 'standard', label: 'A' }] }),
        q('2'),
      ],
      targets: [{ id: 'a' }, { id: 'b' }],
    });
    expect(index).toEqual({
      targetIds: ['a', 'b'],
      targetCounts: { a: 2, b: 2 },
    });
  });

  it('drops a needsKey flag once a key exists and maps legacy types', () => {
    const [cleared] = clearSatisfiedNeedsKey([q('1', { needsKey: true })]);
    expect(cleared.needsKey).toBeUndefined();
    const content = normalizeContent(
      { questions: [q('1', { type: 'essay' as never })] },
      'x'
    );
    expect(content.questions[0].type).toBe('free-response');
    expect(content.id).toBe('x');
  });
});

describe('reconcileQuestionOrder', () => {
  it('drops removed questions, keeps sections and slots, and appends new ones last', () => {
    const order = [
      { kind: 'section', id: 's1' },
      { kind: 'question', id: 'a' },
      { kind: 'question', id: 'gone' },
      { kind: 'slot', id: 'slot1' },
      { kind: 'section', id: 's2' },
      { kind: 'question', id: 'b' },
    ];
    const questions = ['b', 'a', 'new'].map((id) => ({
      id,
      timeLimit: 0,
      text: id,
      type: 'MC' as const,
      correctAnswer: 'x',
      incorrectAnswers: ['y'],
    }));
    expect(reconcileQuestionOrder(order, questions)).toEqual([
      { kind: 'section', id: 's1' },
      { kind: 'question', id: 'a' },
      { kind: 'slot', id: 'slot1' },
      { kind: 'section', id: 's2' },
      { kind: 'question', id: 'b' },
      { kind: 'question', id: 'new' },
    ]);
    expect(reconcileQuestionOrder(undefined, questions)).toBeUndefined();
  });
});

describe('modified wording levels', () => {
  const mc: FriendlyQuestion = {
    type: 'multiple_choice',
    text: 'What pulls things down?',
    correct_answer: 'Gravity',
    incorrect_answers: ['Wind'],
  };

  it('writes and reads both levels with the same answer key', () => {
    const q = store({
      ...mc,
      modified_text: 'What makes things fall?',
      level2_text: 'Things fall. Why?',
    });
    expect(q.modifiedText).toBe('What makes things fall?');
    expect(q.modifiedLevel2).toEqual({ text: 'Things fall. Why?' });
    expect(q.correctAnswer).toBe('Gravity');
    expect(toFriendlyQuestion(q)).toMatchObject({
      modified_text: 'What makes things fall?',
      level2_text: 'Things fall. Why?',
    });
  });

  it('clears a level with null and keeps Level 2 stimuli', () => {
    const existing = store({ ...mc, modified_text: 'A', level2_text: 'B' });
    existing.modifiedLevel2 = { text: 'B', stimulusIds: ['s1'] };
    const q = store(
      { ...mc, id: existing.id, modified_text: null, level2_text: null },
      existing
    );
    expect(q.modifiedText).toBeUndefined();
    expect(q.modifiedLevel2).toEqual({ stimulusIds: ['s1'] });
  });

  it('keeps both levels cleared when a new prompt comes back with the old wording', () => {
    const existing = store({ ...mc, modified_text: 'A', level2_text: 'B' });
    const q = store(
      {
        ...mc,
        id: existing.id,
        text: 'A new prompt',
        modified_text: 'A',
        level2_text: 'B',
      },
      existing
    );
    expect(q.modifiedText).toBeUndefined();
    expect(q.modifiedLevel2).toBeUndefined();
    const fresh = store(
      { ...mc, id: existing.id, text: 'A new prompt', modified_text: 'New A' },
      existing
    );
    expect(fresh.modifiedText).toBe('New A');
  });

  it('refuses modified wording on a random-number question', () => {
    const existing = {
      ...store({ ...mc, type: 'fill_in_blank', correct_answer: '4' }),
      calc: { variables: [] },
    } as StoredQuestion;
    expect(() =>
      store(
        {
          type: 'fill_in_blank',
          text: existing.text,
          correct_answer: '4',
          id: existing.id,
          modified_text: 'Easier',
        },
        existing
      )
    ).toThrow(/random-number/);
  });
});

describe('structured question fields', () => {
  const partB: StoredQuestion = {
    id: 'b',
    timeLimit: 0,
    text: 'Which details support it?',
    type: 'MA',
    correctAnswer: 'x|y',
    incorrectAnswers: ['z'],
    partGroup: 'g',
    needsPartA: true,
    selectCount: 2,
  };
  const partA: StoredQuestion = {
    ...partB,
    id: 'a',
    type: 'MC',
    correctAnswer: 'x',
    incorrectAnswers: ['y'],
    needsPartA: undefined,
    selectCount: undefined,
  };

  it('keeps part, gate and selection fields through an edit', () => {
    const friendly = toFriendlyQuestion(partB);
    expect(store({ ...friendly, text: 'New words' }, partB)).toMatchObject({
      partGroup: 'g',
      needsPartA: true,
      selectCount: 2,
    });
  });

  it('keeps the ordering credit choice and drops it on a type change', () => {
    const ordering: StoredQuestion = {
      id: 'o',
      timeLimit: 0,
      text: 'Order these',
      type: 'Ordering',
      correctAnswer: 'a|b|c',
      incorrectAnswers: [],
      allowPartialCredit: true,
      orderingCredit: 'position',
    };
    const friendly = toFriendlyQuestion(ordering);
    expect(store(friendly, ordering).orderingCredit).toBe('position');
    const changed = store(
      {
        type: 'multiple_choice',
        text: 'Order these',
        correct_answer: 'a',
        incorrect_answers: ['b'],
      },
      ordering
    );
    expect(changed).not.toHaveProperty('orderingCredit');
  });

  it('drops a select count below the number of correct answers', () => {
    const [, low] = tidyStructuredFields([partA, { ...partB, selectCount: 1 }]);
    expect(low).not.toHaveProperty('selectCount');
  });

  it('tidies fields that no longer fit', () => {
    expect(tidyStructuredFields([partA, partB])[1]).toMatchObject({
      partGroup: 'g',
      needsPartA: true,
      selectCount: 2,
    });
    const [lone] = tidyStructuredFields([partB]);
    expect(lone).not.toHaveProperty('partGroup');
    expect(lone).not.toHaveProperty('needsPartA');
    const [, free] = tidyStructuredFields([
      partA,
      { ...partB, type: 'free-response' },
    ]);
    expect(free).not.toHaveProperty('needsPartA');
    expect(free).not.toHaveProperty('selectCount');
    const [, few] = tidyStructuredFields([partA, { ...partB, selectCount: 5 }]);
    expect(few).not.toHaveProperty('selectCount');
  });
});

describe('categorize questions', () => {
  const input: FriendlyQuestion = {
    type: 'categorize',
    text: 'Sort each sentence.',
    categories: [
      { name: 'Literal', cards: ['The dog ran.'] },
      { name: 'Figurative', cards: ['A zoo.'] },
    ],
    extra_cards: ['under the tree'],
  };

  it('round trips through the stored key', () => {
    const stored = store(input);
    expect(stored.categories).toEqual(['Literal', 'Figurative']);
    expect(stored.correctAnswer).toBe(
      'The dog ran.:Literal|A zoo.:Figurative|under the tree:'
    );
    expect(toFriendlyQuestion(stored)).toMatchObject({
      type: 'categorize',
      categories: input.categories,
      extra_cards: input.extra_cards,
    });
  });

  it('rejects one category and repeated names', () => {
    expect(() =>
      store({ ...input, categories: [{ name: 'Literal', cards: ['a'] }] })
    ).toThrow(/2 to 4/);
    expect(() =>
      store({
        ...input,
        categories: [
          { name: 'Literal', cards: ['a'] },
          { name: 'Literal', cards: ['b'] },
        ],
      })
    ).toThrow(/different/);
  });
});
