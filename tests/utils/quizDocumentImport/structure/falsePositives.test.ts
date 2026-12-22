import { describe, expect, it } from 'vitest';
import { parseDocument } from '@/utils/quizDocumentImport';
import { parseStructuredDocument } from '@/utils/quizDocumentImport/structure';
import {
  isReadAloud,
  isStopLine,
  partOpening,
  sectionTitleOf,
  selectCountOf,
} from '@/utils/quizDocumentImport/structure/patterns';
import { paragraph, toLines } from './gradeFourTest';

const OPTIONS = { multiAnswer: true, passages: true };
const CHOICES = 'A. one\nB. two\nC. three\nD. four';

const SAME: [string, string][] = [
  [
    'a lab with parts in its prompt',
    `1. Part A of the lab used salt water. What did it test?\n${CHOICES}\n2. In Part B of the lab, which cup froze first?\n${CHOICES}`,
  ],
  [
    'a section named inside a sentence',
    `1. Look at Section 2 of the map. Which river is shown?\n${CHOICES}\n2. Who wrote Section 2: The Rights of Man?\n${CHOICES}`,
  ],
  [
    'a science item about stop',
    `1. Which codons stop translation?\n${CHOICES}\n2. What makes a rolling ball stop?\nA. friction\nB. STOP signs\nC. light\nD. sound`,
  ],
  [
    'a stop line between two items',
    `Section 1 | Reading\n1. What is shown?\n${CHOICES}\nSTOP\n2. What is next?\n${CHOICES}`,
  ],
  [
    'long numbered tasks after a reading cue',
    `Read the article about rivers before class.\n1. Explain how the river changed the town, and use at least two details from the article to support your thinking about the people.\n2. Describe the problem that the town faced after the flood, and tell how the neighbors worked together to solve that problem.\n3. Compare the town before the flood with the town after the flood, and include one detail for each part of your answer.`,
  ],
  [
    'a short numbered lab procedure',
    '1. Follow the steps.\n1 Pour the water.\n2 Stir it.\n3 Wait.\nWhat happened?',
  ],
  [
    'a paragraph mention with no passage',
    `1. Read paragraph 3 of your textbook. What is a delta?\n${CHOICES}`,
  ],
  [
    'two numbers asked for in one choice',
    '1. Choose two numbers that add up to ten.\nA. 3 and 7\nB. 4 and 5\nC. 2 and 9',
  ],
  [
    'a sort with no category row',
    '1. Sort the animals into two groups and explain your groups.',
  ],
  [
    'a sort whose grid could be cards or categories',
    '1. Sort the words into each category.\ncat    oak\nrose    dog\nfern    fish\nplant    animal',
  ],
  [
    'an order prompt with no list',
    '1. Put the numbers in order from least to greatest: 4, 9, 2.',
  ],
  [
    'a question about reading aloud',
    `1. Why should you read aloud to your teacher?\n${CHOICES}`,
  ],
  [
    'a plain test with a plain key',
    `1. What is shown?\n${CHOICES}\n2. What is next?\n${CHOICES}\n3. What is last?\n${CHOICES}\nAnswer Key\n1. A\n2. C\n3. D`,
  ],
];

describe('text that only looks like structure', () => {
  it.each(SAME)('reads %s the way it does today', (_name, text) => {
    const { questions, texts, warnings, keySummary } = parseStructuredDocument(
      toLines(text),
      OPTIONS
    );
    const today = parseDocument(toLines(text), OPTIONS);
    expect({ questions, texts, warnings, keySummary }).toEqual({
      questions: today.questions,
      texts: today.texts,
      warnings: today.warnings,
      keySummary: today.keySummary,
    });
  });

  it('keeps today’s note when only a Part B follows', () => {
    const { questions } = parseStructuredDocument(
      toLines(
        `1. Part A of the lab used salt.\n${CHOICES}\nPart B of the lab used sugar.\n${CHOICES}`
      ),
      OPTIONS
    );
    expect(questions.every((q) => q.partGroup === undefined)).toBe(true);
  });

  it('keeps a quoted paragraph that doesn’t match the passage', () => {
    const passage = [1, 2, 3].map((n) => `${n} ${paragraph(n)}`).join('\n');
    const { questions } = parseStructuredDocument(
      toLines(
        `Read the passage.\n${passage}\n1. Read paragraph 2.\nA quite different line that is not printed in the passage at all.\nWhat does it mean?\n${CHOICES}`
      ),
      OPTIONS
    );
    expect(questions[0].text).toContain('A quite different line');
    expect(questions[0].passageRef).toMatchObject({ from: 2, to: 2 });
  });

  it('leaves partial credit off for uneven partial points', () => {
    const { questions } = parseStructuredDocument(
      toLines(
        `1. Choose two answers.\n${CHOICES}\nAnswer Key\n1. A, B\n3 POINTS\nAward points as follows: 2/2 = 3, 1/2 = 1`
      ),
      OPTIONS
    );
    expect(questions[0]).toMatchObject({
      type: 'MA',
      points: 3,
      correctAnswer: 'one|two',
    });
    expect(questions[0].allowPartialCredit).toBeUndefined();
    expect(questions[0].warnings).toEqual([
      'The answer key’s partial points aren’t even, so partial credit is off for this question.',
    ]);
  });

  it('awards nothing when only some students earn it', () => {
    const { questions } = parseStructuredDocument(
      toLines(
        `Section 1 | Self-Reflection\n1. What did you learn?\nAnswer Key\nSection 1 | Self-Reflection\nAward 2 points to all students who finish.\n1. 2 POINTS`
      ),
      OPTIONS
    );
    expect(questions[0].ref?.sectionNotScored).toBeUndefined();
  });
});

describe('line patterns', () => {
  it.each([
    ['Section 2 | Show What You Know', 2],
    ['Section 2: Reading', 2],
    ['Part 1 - Vocabulary', 1],
    ['Part II: Writing', 2],
  ])('reads “%s” as a section', (text, printed) => {
    expect(sectionTitleOf(text)?.printed).toBe(printed);
    expect(partOpening(text)).toBeNull();
  });

  it.each([
    'Part A: What is the theme?',
    'Part B - Which detail supports it?',
    'Section 2 of the map shows a river.',
    'Section 2: Describe how the river changed.',
    'Part 1 of the lab was hard',
  ])('does not read “%s” as a section', (text) => {
    expect(sectionTitleOf(text)).toBeNull();
  });

  it('knows a stop line from a sentence about stopping', () => {
    expect(isStopLine('STOP')).toBe(true);
    expect(isStopLine('Stop here and wait for your teacher.')).toBe(true);
    expect(isStopLine('Wait for your teacher before you go on.')).toBe(true);
    expect(isStopLine('Stop')).toBe(false);
    expect(isStopLine('Stop codons end a protein.')).toBe(false);
  });

  it('counts only answers', () => {
    expect(selectCountOf('Select two answers.')).toBe(2);
    expect(selectCountOf('Choose the 3 correct answers.')).toBe(3);
    expect(selectCountOf('Choose two details from the story.')).toBeUndefined();
    expect(selectCountOf('Choose the best answer.')).toBeUndefined();
  });

  it('needs an instruction to read to the teacher', () => {
    expect(isReadAloud('Read the poem aloud to your teacher.')).toBe(true);
    expect(isReadAloud('Read the poem. Tell your teacher.')).toBe(false);
    expect(isReadAloud('Mia had to read. She sang aloud to the teacher.')).toBe(
      false
    );
  });

  it('stays fast on long hostile lines', () => {
    const long = [
      `1. ${'read '.repeat(20000)}`,
      `1. ${'sort into '.repeat(10000)}`,
      `STOP${' '.repeat(50000)}x`,
      `1. ${'number the events '.repeat(8000)}`,
      `Answer Key ${'1/2 = '.repeat(10000)}`,
    ];
    const started = performance.now();
    parseStructuredDocument(toLines(long.join('\n')), OPTIONS);
    expect(performance.now() - started).toBeLessThan(4000);
  });
});
