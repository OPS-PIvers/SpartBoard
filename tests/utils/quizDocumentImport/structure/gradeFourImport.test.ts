import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  extractedToQuizData,
  readQuizDocument,
} from '@/utils/quizDocumentImport';
import {
  mergeKeyLines,
  parseStructuredDocument,
} from '@/utils/quizDocumentImport/structure';
import type { DocLine, ExtractedQuiz } from '@/utils/quizDocumentImport';
import { parseCategorizeAnswer } from '@/functions/src/shared/quizCategorize';
import { quizMaxPoints } from '@/utils/quizMaxPoints';
import { partLetters } from '@/utils/quizPartGroups';
import { passageRows } from '@/utils/quizPassage';
import { sessionSectionsFor } from '@/utils/quizSections';
import { KEY_TEXT, TEST_TEXT, paragraph, toLines } from './gradeFourTest';

const OPTIONS = { multiAnswer: true, passages: true };

const asQuiz = (read: Partial<ExtractedQuiz>): ExtractedQuiz => ({
  title: 'Unit 3 Assessment',
  questions: [],
  images: [],
  warnings: [],
  ...read,
});

const toQuiz = (read: ExtractedQuiz) =>
  extractedToQuizData(read, { sections: true, equations: true });

const wholeTest = () =>
  asQuiz(
    parseStructuredDocument(toLines(`${TEST_TEXT}\n${KEY_TEXT}`), OPTIONS)
  );

function printed(text: string): DocLine[] {
  const out: DocLine[] = [];
  let page = 1;
  let y = 740;
  for (const line of text.split('\n')) {
    const words = line.split(' ');
    const numbered = /^\d{1,2} [A-Z]/.test(line);
    const rows: string[] = [];
    for (const word of words) {
      const last = rows.at(-1);
      if (last !== undefined && `${last} ${word}`.length <= 80)
        rows[rows.length - 1] = `${last} ${word}`;
      else rows.push(word);
    }
    y -= 8;
    for (const [i, row] of rows.entries()) {
      if (y < 60) {
        page += 1;
        y = 740;
      }
      out.push({
        text: row,
        page,
        y,
        segments: [{ text: row, x: numbered && i > 0 ? 90 : 72, xEnd: 500 }],
      });
      y -= 14;
    }
  }
  return out;
}

describe('importing a Grade 4 style assessment', () => {
  it('builds the sections with their directions, stops and award', () => {
    const quiz = toQuiz(wholeTest());
    expect(quiz.sections?.map(({ id: _id, ...s }) => s)).toEqual([
      { title: 'Section 1 | Fluency', stopAfter: true },
      {
        title: 'Section 2 | Show What You Know',
        directions: 'Read the passage. Then answer the questions.',
        stopAfter: true,
      },
      {
        title: 'Section 3 | Grow What You Know',
        directions: 'Answer each question. You may look back at the passage.',
      },
      {
        title: 'Section 4 | Self-Reflection',
        directions: 'Think about your work in this unit.',
        notScored: true,
        awardPoints: 2,
      },
    ]);
    expect(sessionSectionsFor(quiz).map((s) => s.questionIds.length)).toEqual([
      1, 6, 3, 2,
    ]);
  });

  it('gives every item its type and points, and totals 34', () => {
    const quiz = toQuiz(wholeTest());
    expect(quiz.questions.map((q) => [q.type, q.points])).toEqual([
      ['free-response', 4],
      ['MC', 2],
      ['MA', 2],
      ['MC', 2],
      ['MC', 2],
      ['Categorize', 4],
      ['Ordering', 4],
      ['free-response', 5],
      ['MC', 2],
      ['free-response', 5],
      ['free-response', undefined],
      ['free-response', undefined],
    ]);
    expect(quizMaxPoints(quiz.questions, sessionSectionsFor(quiz))).toBe(34);
    expect(wholeTest().warnings).toEqual([]);
  });

  it('links the two parts and gates Part B', () => {
    const { questions } = toQuiz(wholeTest());
    const [a, b] = questions.slice(3, 5);
    expect(a.partGroup).toBeTruthy();
    expect(b.partGroup).toBe(a.partGroup);
    expect([a.needsPartA, b.needsPartA]).toEqual([undefined, true]);
    expect([...partLetters(questions).values()]).toEqual(['A', 'B']);
    expect(a.correctAnswer).toContain('Hard times');
    expect(
      wholeTest()
        .questions.flatMap((q) => q.warnings)
        .join(' ')
    ).not.toContain('depend on Part A');
  });

  it('keys the select-two, sort and ordering items with partial credit', () => {
    const { questions } = toQuiz(wholeTest());
    expect(questions[2]).toMatchObject({
      selectCount: 2,
      correctAnswer: 'They bring ropes.|They pull the ferry free.',
      allowPartialCredit: true,
    });
    expect(questions[5].categories).toEqual(['Literal', 'Figurative']);
    expect(
      parseCategorizeAnswer(questions[5].correctAnswer).map((p) => p.category)
    ).toEqual(['Literal', 'Figurative', 'Figurative', 'Literal']);
    expect(questions[6]).toMatchObject({
      allowPartialCredit: true,
      orderingCredit: 'position',
      correctAnswer: [
        'Rosa paints the ferry.',
        'A storm carries the ferry away.',
        'Neighbors pull the ferry off the sandbar.',
        'The ferry leads the parade.',
      ].join('|'),
    });
  });

  it('brings the passage in as numbered paragraphs and quotes from it', () => {
    const quiz = toQuiz(wholeTest());
    const stimulus = quiz.stimuli?.[0];
    expect(quiz.stimuli).toHaveLength(1);
    expect(stimulus?.passage?.title).toBe('The Yellow Ferry');
    expect(stimulus?.passage?.byline).toBe('by Dana Whitlow');
    const rows = stimulus?.passage ? passageRows(stimulus.passage) : [];
    expect(rows.map((r) => r.number)).toEqual([
      1,
      2,
      3,
      null,
      4,
      5,
      6,
      7,
      null,
      8,
      9,
      10,
    ]);
    expect(quiz.questions[1].passageRef).toEqual({
      stimulusId: stimulus?.id,
      from: 4,
      to: 4,
    });
    expect(quiz.questions[1].text).toBe(
      'Read paragraph 4. What does “roared like a hungry lion” tell the reader about the wind?'
    );
    expect(quiz.questions[7].passageRef).toMatchObject({ from: 8, to: 9 });
    expect(quiz.questions[1].stimulusIds).toEqual([stimulus?.id]);
    expect(quiz.questions[0].stimulusIds).toBeUndefined();
  });

  it('makes the read-aloud section a teacher-scored item', () => {
    const [first] = toQuiz(wholeTest()).questions;
    expect(first.teacherScored).toBe(true);
    expect(first.text).toContain('fluently to your teacher');
    expect(first.text).toContain('A gray cat sat on the wall.');
  });

  it('reads the same quiz from wrapped PDF lines', () => {
    const shape = (read: ExtractedQuiz) => ({
      questions: read.questions,
      passages: read.texts?.map((t) => t.text),
    });
    const fromPdf = asQuiz(
      parseStructuredDocument(printed(`${TEST_TEXT}\n${KEY_TEXT}`), OPTIONS)
    );
    const anchors = (json: string) => json.replace(/item-\d+/g, 'item');
    expect(anchors(JSON.stringify(shape(fromPdf)))).toBe(
      anchors(JSON.stringify(shape(wholeTest())))
    );
  });

  it('reads the key from its own file', () => {
    const test = asQuiz(parseStructuredDocument(toLines(TEST_TEXT), OPTIONS));
    expect(test.questions[4].needsPartA).toBeUndefined();
    const keyed = mergeKeyLines(test, toLines(KEY_TEXT), 'file', OPTIONS);
    expect(keyed.questions.map((q) => q.correctAnswer)).toEqual(
      wholeTest().questions.map((q) => q.correctAnswer)
    );
    const quiz = toQuiz(keyed);
    expect(quizMaxPoints(quiz.questions, sessionSectionsFor(quiz))).toBe(34);
  });

  it('warns when the printed total differs', () => {
    const read = parseStructuredDocument(
      toLines(`${TEST_TEXT}\n${KEY_TEXT.replace('Points: 34', 'Points: 40')}`),
      OPTIONS
    );
    expect(read.warnings).toEqual([
      'The answer key’s total is 40 points. These questions add up to 34.',
    ]);
  });

  it('leaves a sort without a key waiting for answers', () => {
    const quiz = toQuiz(
      asQuiz(parseStructuredDocument(toLines(TEST_TEXT), OPTIONS))
    );
    expect(quiz.questions[5]).toMatchObject({
      type: 'Categorize',
      needsKey: true,
      categories: ['Literal', 'Figurative'],
    });
  });
});

describe('other ways the same things are printed', () => {
  const passage = [1, 2, 3, 4].map((n) => `${n} ${paragraph(n)}`).join('\n');
  const read = (text: string) =>
    parseStructuredDocument(toLines(text), OPTIONS);

  it('gives a quote printed above two questions to both of them', () => {
    const { questions } = read(
      `Read the passage. Then answer questions 1-3.\n${passage}\n1. What is the setting?\nA. a town\nB. a farm\nRead paragraphs 2 and 3. Then answer questions 2 and 3.\n${paragraph(2)}\n${paragraph(3)}\n2. Who helps?\nA. Rosa\nB. a cat\n3. What color is it?\nA. red\nB. yellow\n4. Write a new ending.`
    );
    expect(questions.map((q) => q.passageRef?.from)).toEqual([
      undefined,
      2,
      2,
      undefined,
    ]);
    expect(questions.map((q) => q.sharedTextId)).toEqual([
      'passage-1',
      'passage-1',
      'passage-1',
      undefined,
    ]);
    expect(questions[0].options.map((o) => o.text)).toEqual([
      'a town',
      'a farm',
    ]);
    expect(questions[1].text).toBe('Read paragraphs 2 and 3. Who helps?');
  });

  it('ignores a section heading repeated on the next page', () => {
    const { questions } = read(
      'Section 1 | Reading\n1. One?\nA. a\nB. b\nSection 1 | Reading (continued)\n2. Two?\nA. a\nB. b\nSection 2 | Writing\nDirections: Write in full sentences.\n3. Write a letter.'
    );
    expect(questions.map((q) => q.ref?.section)).toEqual([1, 1, 2]);
    expect(questions[2].text).toBe('Write a letter.');
    expect(questions[2].ref?.sectionDirections).toBe(
      'Write in full sentences.'
    );
  });

  it.each([
    [['10', '1', '5'], '1. 1 2. 5 3. 10', '1|5|10'],
    [['3', '0', '-3'], '1. -3 2. 0 3. 3', '-3|0|3'],
    [['2', '1', '3'], '1. 3 2. 1 3. 2', '3|1|2'],
    [
      ['Cell wall', 'Cell', 'Nucleus'],
      'Cell, Nucleus, Cell wall',
      'Cell|Nucleus|Cell wall',
    ],
  ])('orders look-alike items %j from the key "%s"', (items, key, order) => {
    const { questions } = read(
      `1. Number the steps in order.\n${items.map((i) => `___ ${i}`).join('\n')}\nAnswer Key\n1. ${key}\n3 POINTS`
    );
    expect(questions[0]).toMatchObject({
      type: 'Ordering',
      correctAnswer: order,
    });
  });

  it('takes the order from the numbers a key puts on the blanks', () => {
    const { questions } = read(
      '1. Number the steps in order.\n___ Eat the toast.\n___ Slice the bread.\n___ Toast the bread.\nAnswer Key\n1. 3, 1, 2\n3 POINTS'
    );
    expect(questions[0]).toMatchObject({
      type: 'Ordering',
      points: 3,
      correctAnswer: 'Slice the bread.|Toast the bread.|Eat the toast.',
    });
  });
});

const run = (text: string, props = '') =>
  `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const para = (...runs: string[]) => `<w:p>${runs.join('')}</w:p>`;

async function docx(body: string): Promise<File> {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`
  );
  return new File([await zip.generateAsync({ type: 'blob' })], 'test.docx');
}

describe('reading a Word file', () => {
  const body = [
    para(run('Read the passage.')),
    para(run('The Yellow Ferry')),
    para(
      run('1 Every spring, the town held a '),
      run('boat parade', '<w:i/>'),
      run(' on the river, and people tied ribbons to every canoe.')
    ),
    para(run(`2 ${paragraph(2)}`)),
    para(run(`3 ${paragraph(3)}`)),
    para(run('1. What does the word '), run('ached', '<w:b/>'), run(' mean?')),
    para(run('A. hurt', '<w:b/>')),
    para(run('B. shone')),
  ].join('');

  it('keeps bold and italic with the option on', async () => {
    const read = await readQuizDocument(await docx(body), {
      ...OPTIONS,
      structure: true,
    });
    expect(read.structured).toBe(true);
    expect(read.questions[0].text).toBe('What does the word **ached** mean?');
    expect(read.questions[0].correctAnswer).toBe('hurt');
    expect(JSON.stringify(read.texts?.[0].passage)).toContain(
      '*boat parade* on the river'
    );
  });

  it('reads plain text with the option off', async () => {
    const file = await docx(body);
    const off = await readQuizDocument(file, OPTIONS);
    expect(off).toEqual(
      await readQuizDocument(file, { ...OPTIONS, structure: false })
    );
    expect(JSON.stringify(off)).not.toContain('*');
    expect(off.structured).toBeUndefined();
  });
});
