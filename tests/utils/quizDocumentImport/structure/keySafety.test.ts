import { describe, expect, it } from 'vitest';
import { parseDocument } from '@/utils/quizDocumentImport';
import { parseStructuredDocument } from '@/utils/quizDocumentImport/structure';
import { isPartAGate } from '@/utils/quizDocumentImport/structure/patterns';
import { paragraph, toLines } from './gradeFourTest';

const OPTIONS = { multiAnswer: true, passages: true };
const CHOICES = 'A. one\nB. two\nC. three\nD. four';
const read = (text: string) => parseStructuredDocument(toLines(text), OPTIONS);
const today = (text: string) => parseDocument(toLines(text), OPTIONS);
const answers = (quiz: { questions: { correctAnswer: string }[] }) =>
  quiz.questions.map((q) => q.correctAnswer);
const items = (count: number) =>
  Array.from({ length: count }, (_, i) => `${i + 1}. What is shown?`).map(
    (stem) => `${stem}\n${CHOICES}`
  );

describe('sorting keys', () => {
  it.each([
    ['Living', 'Nonliving'],
    ['Living', 'Not living'],
    ['Noun', 'Pronoun'],
  ])('keeps %s and %s apart', (short, long) => {
    const { questions } = read(
      `1. Sort the words into each category.\n${short}    ${long}\nrock\nwater\ndog\ntree\nAnswer Key\n1. ${long}: rock, water\n${short}: dog, tree`
    );
    expect(questions[0].type).toBe('Categorize');
    expect(questions[0].correctAnswer.split('|')).toEqual([
      `rock:${long}`,
      `water:${long}`,
      `dog:${short}`,
      `tree:${short}`,
    ]);
  });
});

describe('numbered questions after a reading cue', () => {
  const prompt = (n: number) =>
    `${n}. In your own words, tell how the river changed the lives of the people in the town, and use two details from the article to support it.`;

  it('keeps long prompts that end the test', () => {
    const { questions } = read(
      `Read the article, then respond in complete sentences.\n${[1, 2, 3].map(prompt).join('\n')}`
    );
    expect(questions).toHaveLength(3);
  });

  it('keeps long statements when another part follows', () => {
    const statement = (n: number) =>
      `${n}. The people of the town built a new bridge after the flood because the old bridge was too low, and the river had carried it far away.`;
    const { questions } = read(
      `Part 1: True or False\nRead the story, then mark each statement.\n${[1, 2, 3].map(statement).join('\n')}\nPart 2: Multiple Choice\n${items(2).join('\n')}\nAnswer Key\nPart 1: True or False\n1. True\n2. False\n3. True\nPart 2: Multiple Choice\n1. A\n2. B`
    );
    expect(questions).toHaveLength(5);
    expect(answers({ questions: questions.slice(3) })).toEqual(['one', 'two']);
  });

  it('reads dotted paragraphs as a passage only when a question names one', () => {
    const passage = `Read the passage.\n${[1, 2, 3].map((n) => `${n}. ${paragraph(n)} ${paragraph(n)}`).join('\n')}`;
    const named = `1. Read paragraph 2. What is shown?\n${CHOICES}`;
    expect(read(`${passage}\n${named}`).questions).toHaveLength(1);
    expect(read(`${passage}\n${items(2).join('\n')}`).questions).toHaveLength(
      today(`${passage}\n${items(2).join('\n')}`).questions.length
    );
  });
});

describe('answers in a key that prints points', () => {
  it('reads several answers on one line', () => {
    const text = `${items(3).join('\n')}\nAnswer Key\n1 point each\n1. A 2. B 3. C`;
    expect(answers(today(text))).toEqual(['one', 'two', 'three']);
    expect(answers(read(text))).toEqual(['one', 'two', 'three']);
  });

  it('reads two columns', () => {
    const text = `${items(4).join('\n')}\nAnswer Key\n1 point each\n1. A  3. C\n2. B  4. D`;
    expect(answers(read(text))).toEqual(answers(today(text)));
    expect(answers(read(text))).toEqual(['one', 'two', 'three', 'four']);
  });

  it('counts only answers that fit', () => {
    const { questions, keySummary } = read(
      `${items(2).join('\n')}\nAnswer Key\n1. A (2 points)\n2. seventeen (2 points)`
    );
    expect(questions.map((q) => q.points)).toEqual([2, 2]);
    expect(questions[1].correctAnswer).toBe('');
    expect(keySummary?.matched).toBe(1);
  });

  it('keeps an answer that is a number of points', () => {
    const { questions } = read(
      `1. How many points did Sam score?\n2. What is shown?\n${CHOICES}\nAnswer Key\n1. 12 points\n2. A (3 points)`
    );
    expect(questions[0].correctAnswer).toBe('12 points');
    expect(questions[0].points).toBeUndefined();
    expect(questions[1]).toMatchObject({ correctAnswer: 'one', points: 3 });
  });

  it('leaves points inside a sentence alone', () => {
    const { questions } = read(
      `${items(2).join('\n')}\nAnswer Key\n1. B. A line is set by 2 points.\n2. A, C (1 point each)`
    );
    expect(questions[0]).toMatchObject({ correctAnswer: 'two' });
    expect(questions[0].points).toBeUndefined();
    expect(questions[1]).toMatchObject({
      correctAnswer: 'one|three',
      points: 2,
    });
  });

  it('keeps short answers scoring themselves', () => {
    const text = `1. What is 2 + 2?\n2. What is the capital of France?\nAnswer Key\n1. 4\n2. Paris`;
    const kind = (quiz: { questions: { type: string }[] }) =>
      quiz.questions.map((q) => q.type);
    const pointed = text.replace('Paris', 'Paris (2 points)');
    expect(kind(read(pointed))).toEqual(kind(today(text)));
    expect(answers(read(pointed))).toEqual(['4', 'Paris']);
  });

  it('keeps an answer that names a total', () => {
    const { questions } = read(
      `1. What is shown?\n${CHOICES}\n2. What does the last row say?\nAnswer Key\n1. A (2 points)\n2. Total: 45`
    );
    expect(questions[1].correctAnswer).toBe('Total: 45');
  });

  it('reads a very long key line quickly', () => {
    const start = Date.now();
    read(
      `${items(2).join('\n')}\nAnswer Key\n1. A (2 points)\n${'. '.repeat(50_000)}\n2. B`
    );
    expect(Date.now() - start).toBeLessThan(2_000);
  });
});

describe('passages keep all their text', () => {
  const verse = [
    'The river ran',
    'beneath the pines',
    'and no one heard',
    'its quiet lines',
    'until the snow',
  ].join('\n');
  const passage = `Read the poem.\n1 ${paragraph(1)}\n2 ${paragraph(2)}\n${verse}\n3 ${paragraph(3)}`;

  it('keeps a verse between numbered paragraphs', () => {
    const { texts } = read(`${passage}\n${items(2).join('\n')}`);
    expect(texts).toHaveLength(1);
    expect(texts[0].passage?.blocks).toHaveLength(3);
    expect(texts[0].text).toContain('until the snow');
    expect(texts[0].text).toContain(paragraph(3));
  });

  it('keeps unnumbered lines after the last paragraph', () => {
    const { texts, questions } = read(
      `${passage}\nThat was the last winter anyone lived there.\npines: tall trees\nAnswer the questions below.\n${items(2).join('\n')}`
    );
    expect(texts[0].passage?.blocks).toHaveLength(3);
    expect(texts[0].text).toContain('That was the last winter');
    expect(texts[0].text).toContain('pines: tall trees');
    expect(texts[0].text).not.toContain('Answer the questions');
    expect(questions).toHaveLength(2);
  });
});

describe('Part A rules', () => {
  it.each([
    ['Students must have Part A correct to receive credit for Part B.', true],
    [
      'Students will not receive credit for Part B unless Part A is correct.',
      true,
    ],
    [
      'Students do not need to have Part A correct to receive credit for Part B.',
      false,
    ],
    [
      'Students don’t have to get Part A correct to receive credit for Part B.',
      false,
    ],
    [
      'Students must receive points for Part B regardless of whether Part A is correct.',
      false,
    ],
  ])('%s', (sentence, gate) => {
    expect(isPartAGate(sentence)).toBe(gate);
  });
});
