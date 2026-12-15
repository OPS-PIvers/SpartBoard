/**
 * Layouts from a set of math and science tests: directions over a run of
 * problems, closing notes, stimulus sets, written parts, choose-N sections,
 * two-column choices and table borders.
 */
import { describe, it, expect } from 'vitest';
import { parseDocument } from '@/utils/quizDocumentImport/parseQuestions';
import {
  layoutPage,
  stripRunningLines,
  type LayoutItem,
} from '@/utils/quizDocumentImport/pdfLayout';
import {
  growPicturesToLabels,
  placePictureLines,
  type PageBox,
  type PositionedLine,
} from '@/utils/quizDocumentImport/pdfPictures';
import type { DocLine } from '@/utils/quizDocumentImport/types';

/** A PDF line: one segment per `[text, x]`, on `page` at baseline `y`. */
const pdf = (
  page: number,
  y: number,
  parts: Array<[string, number]>,
  bold = false
): DocLine => ({
  text: parts.map(([text]) => text).join(' '),
  segments: parts.map(([text, x]) => ({
    text,
    x,
    xEnd: x + text.length * 5,
    left: x / 612,
  })),
  page,
  y,
  ...(bold ? { emphasized: true } : {}),
});

/** Lines down one page, 14pt apart unless a line gives its own gap. */
const page = (
  rows: Array<string | [string, number] | [string, number, boolean]>,
  top = 740
): DocLine[] => {
  let y = top;
  return rows.map((row) => {
    const [text, gap, bold] = typeof row === 'string' ? [row, 14] : row;
    y -= gap;
    return pdf(1, y, [[text, 72]], bold ?? false);
  });
};

describe('directions over a run of problems', () => {
  it('copies "Solve each equation" in front of each problem after it', () => {
    const { questions } = parseDocument(
      page([
        'Name: ______________ Date: ________',
        ['Solve each equation. Show your work.', 40],
        ['1. 2x + 3 = 11', 40],
        'when x is a whole number',
        'from 1 to 10.',
        ['2. 5x - 4 = 21', 60],
        'when x is a whole number',
        'from 1 to 10.',
        ['3. 7x = 49', 60],
      ])
    );
    expect(questions).toHaveLength(3);
    for (const q of questions) {
      expect(q.text).toMatch(/^Solve each equation\. Show your work\./);
    }
  });

  it('stops copying them at a problem that gives its own directions', () => {
    const { questions } = parseDocument(
      page([
        'Name: ______________ Date: ________',
        ['Simplify each expression.', 40],
        ['1. 3(x + 2) - x', 40],
        'where x is a whole number',
        'from 1 to 10.',
        ['2. Graph the line y = 2x + 1 on the grid.', 60],
        'Label both axes and',
        'mark the intercept.',
        ['3. 4x + 2x', 60],
      ])
    );
    expect(questions[0].text).toMatch(/^Simplify each expression/);
    expect(questions[1].text).not.toMatch(/Simplify/);
    expect(questions[2].text).not.toMatch(/Simplify/);
  });

  it('leaves answer-sheet directions to the test, not each problem', () => {
    const { questions } = parseDocument(
      page([
        'Unit Test',
        ['Circle the best answer on your answer sheet.', 40],
        ['1. What is 2 + 2?', 40],
        'A. 3',
        'B. 4',
      ])
    );
    expect(questions[0].text).toBe('What is 2 + 2?');
  });
});

describe('a closing note under the last question', () => {
  it('is not read into that question', () => {
    const { questions } = parseDocument(
      page([
        '1. Explain why the sky looks blue.',
        'Use the words light and',
        'scatter in your answer.',
        ['2. Name two greenhouse gases.', 80],
        'Give one source',
        'of each gas.',
        ['Look your answers over before you turn this in. Good luck!', 120],
      ])
    );
    expect(questions).toHaveLength(2);
    expect(questions[1].text).toBe(
      'Name two greenhouse gases. Give one source of each gas.'
    );
  });
});

describe('a blank in the margin for the answer', () => {
  it('is dropped from the question', () => {
    const line = pdf(1, 600, [
      ['1. Factor x² + 5x + 6.', 72],
      ['__________________', 420],
    ]);
    const { questions } = parseDocument([line]);
    expect(questions[0].text).toBe('Factor x² + 5x + 6.');
  });
});

describe('a stimulus set', () => {
  const lines = page([
    '1. The next set of questions refer to the excerpt below.',
    ['The river rose for six days in a row. Farmers moved their', 28],
    'animals to higher ground and the town opened its school as a',
    'shelter. Boats carried supplies to the families who stayed.',
    ['What caused the town to open its school?', 28],
    'A. a fire',
    'B. a flood',
    ['2. Where did farmers move their animals?', 30],
    'A. to higher ground',
    'B. to the school',
    ['3. What is 3 + 4?', 30],
    'A. 7',
    'B. 8',
  ]);

  it('keeps the excerpt as a passage and the last paragraph as the stem', () => {
    const { questions, texts } = parseDocument(lines);
    expect(texts).toHaveLength(1);
    expect(texts[0].text).toMatch(/^The river rose/);
    expect(questions[0].text).toBe('What caused the town to open its school?');
  });

  it('shares the passage with the questions that follow, up to a new stem', () => {
    const { questions, texts } = parseDocument(lines);
    const id = texts[0].id;
    expect(questions.map((q) => q.sharedTextId)).toEqual([id, id, id]);
  });
});

describe('a bold title over an article', () => {
  it('names the passage instead of opening a section', () => {
    const { questions, texts } = parseDocument(
      page([
        '1. What is a habitat?',
        'A. a home',
        'B. a food',
        ['Rivers Run Dry Across the Plains', 40, true],
        ['Farmers on the plains have watched their rivers shrink for a', 20],
        'decade. Wells that once reached water at forty feet now go',
        'twice as deep. Scientists say the dry years will keep coming,',
        'and towns along the river are already planning for less water.',
        ['2. Which best identifies the author’s claim?', 30],
        'A. Rivers are shrinking.',
        'B. Wells are shallow.',
      ]),
      { passages: true }
    );
    expect(texts[0].label).toBe('Rivers Run Dry Across the Plains');
    expect(questions[1].sharedTextId).toBe(texts[0].id);
    expect(questions[1].ref?.sectionName).toBeUndefined();
  });
});

describe('lettered lines that each ask for written work', () => {
  it('are the parts of one written question, not answer choices', () => {
    const { questions } = parseDocument(
      page([
        '1. A cart rolls across a table at a steady speed.',
        'A) Use this data to make a position-time graph.',
        'B) Create a velocity-time graph for the motion of the cart.',
        'C) Construct a motion map for the cart.',
      ])
    );
    expect(questions[0].type).toBe('free-response');
    expect(questions[0].options).toHaveLength(0);
    expect(questions[0].text).toMatch(/B\) Create a velocity-time graph/);
  });

  it('are parts under a free-response heading, even when one asks to identify', () => {
    const { questions } = parseDocument(
      page([
        '1. What is 2 + 2?',
        'A. 3',
        'B. 4',
        ['FRQ - Free Response Question', 40, true],
        ['2. Populations of large animals are in decline.', 30],
        'a. Calculate the percent loss from 1970 to 2000.',
        'b. Identify one cause of the decline.',
      ])
    );
    expect(questions[1].type).toBe('free-response');
    expect(questions[1].text).toMatch(/a\. Calculate[\s\S]*b\. Identify/);
  });
});

describe('"Pick 2 out of the 3" over the last questions', () => {
  it('opens a choose-2 section for the questions under it', () => {
    const { questions } = parseDocument(
      page([
        '1. What is 2 + 2?',
        'A. 3',
        'B. 4',
        'C. 5',
        'D. 6',
        ['Pick 2 out of the 3 short answer questions.', 60],
        ['2. Explain osmosis.', 60],
        ['3. Explain diffusion.', 60],
        ['4. Explain active transport.', 60],
      ])
    );
    expect(questions).toHaveLength(4);
    expect(questions[0].text).not.toMatch(/Pick 2/);
    expect(questions[1].ref?.sectionName).toMatch(/^Pick 2/);
    expect(questions[3].ref?.sectionName).toMatch(/^Pick 2/);
  });
});

describe('a learning target with a title', () => {
  it('comes out of the stem: "ELT 3.5: Cell Transport: I can…"', () => {
    const { questions } = parseDocument(
      page([
        'ELT 3.5: Cell Transport: I can explain how materials cross a membrane.',
        '1. Which kind of transport needs energy?',
        'A. diffusion',
        'B. active transport',
      ])
    );
    expect(questions[0].text).toBe('Which kind of transport needs energy?');
    expect(questions[0].suggestedTarget?.code).toBe('ELT 3.5');
  });
});

describe('choices in two columns', () => {
  it('moves a letter printed at the end of the left cell onto the right one', () => {
    const { questions } = parseDocument([
      pdf(1, 700, [['1. Which religion spread along the trade routes?', 72]]),
      pdf(1, 686, [
        ['A) Islam only', 90],
        ['B) Buddhism only', 300],
      ]),
      pdf(1, 672, [
        ['C) Both Islam and Buddhism D)', 90],
        ['Neither of them', 300],
      ]),
    ]);
    expect(questions[0].options.map((o) => o.text)).toEqual([
      'Islam only',
      'Buddhism only',
      'Both Islam and Buddhism',
      'Neither of them',
    ]);
  });

  it('moves it when the left choice’s letter is a cell of its own', () => {
    const { questions } = parseDocument([
      pdf(1, 700, [['1. Which religion spread along the trade routes?', 72]]),
      pdf(1, 686, [
        ['A)', 90],
        ['Islam spread to the C)', 105],
        ['Neither of them', 300],
      ]),
      pdf(1, 672, [
        ['B)', 90],
        ['Buddhism spread east D)', 105],
        ['Both of them', 300],
      ]),
    ]);
    expect(questions[0].options.map((o) => o.text)).toEqual([
      'Islam spread to the',
      'Buddhism spread east',
      'Neither of them',
      'Both of them',
    ]);
  });

  it('leaves a letter that ends a table cell where it is: "Vitamin A."', () => {
    const { questions } = parseDocument([
      pdf(1, 700, [['1. Use the table to answer the question.', 72]]),
      pdf(1, 686, [
        ['Vitamin A.', 90],
        ['helps you see at night', 300],
      ]),
      pdf(1, 672, [
        ['Vitamin C.', 90],
        ['heals cuts', 300],
      ]),
      pdf(1, 658, [['Which vitamin helps you see at night?', 72]]),
      pdf(1, 644, [['A) Vitamin A', 90]]),
      pdf(1, 630, [['B) Vitamin C', 90]]),
    ]);
    expect(questions).toHaveLength(1);
    expect(questions[0].options.map((o) => o.text)).toEqual([
      'Vitamin A',
      'Vitamin C',
    ]);
    expect(questions[0].text).toMatch(/Vitamin A\./);
  });

  it('keeps a one-piece wrap with the choice in its own column', () => {
    const { questions } = parseDocument([
      pdf(1, 700, [['1. Which statement is true?', 72]]),
      pdf(1, 686, [
        ['A) Trade grew along the', 90],
        ['B) Cities shrank', 300],
      ]),
      pdf(1, 674, [['river valleys', 90]]),
      pdf(1, 660, [
        ['C) Farming ended', 90],
        ['D) Taxes fell', 300],
      ]),
    ]);
    expect(questions[0].options.map((o) => o.text)).toEqual([
      'Trade grew along the river valleys',
      'Cities shrank',
      'Farming ended',
      'Taxes fell',
    ]);
  });
});

describe('a bare number followed by "Question N refers…"', () => {
  it('keeps the reference line as the stem of the bare number', () => {
    const { questions } = parseDocument([
      pdf(1, 740, [['17. Which river is longest?', 72]]),
      pdf(1, 726, [['A. Nile', 90]]),
      pdf(1, 712, [['B. Amazon', 90]]),
      pdf(1, 700, [
        ['18.', 72],
        ['Question 19 refers to the map above.', 90],
      ]),
      pdf(1, 686, [['Which region grew the most?', 90]]),
      pdf(1, 672, [['A. North', 90]]),
      pdf(1, 658, [['B. South', 90]]),
    ]);
    expect(questions).toHaveLength(2);
    expect(questions[1].text).toBe(
      'Question 19 refers to the map above. Which region grew the most?'
    );
  });
});

describe('page layout', () => {
  const item = (str: string, x: number, y: number): LayoutItem => ({
    str,
    x,
    y,
    width: str.length * 5,
    fontSize: 10,
  });

  it('reads a table border under a cell as a border, not a fraction bar', () => {
    const lines = layoutPage(
      [item('12', 100, 506), item('15', 160, 506)],
      [
        { x0: 90, x1: 150, y: 503 },
        { x0: 150, x1: 210, y: 503 },
      ]
    );
    expect(lines.map((l) => l.text).join(' ')).not.toMatch(/\//);
  });

  it('drops a copyright footer from a one-page test', () => {
    const [kept] = stripRunningLines([
      {
        page: 1,
        height: 792,
        lines: [
          { text: '1. What is 2 + 2?', segments: [], y: 700 },
          {
            text: 'Unit 2 Test, © 2017 Science Teachers 20231207',
            segments: [],
            y: 30,
          },
        ],
      },
    ]);
    expect(kept.lines.map((l) => l.text)).toEqual(['1. What is 2 + 2?']);
  });

  it('keeps a question line that only mentions copyright', () => {
    const text = 'Why does copyright law protect the authors of books?';
    const [kept] = stripRunningLines([
      {
        page: 1,
        height: 792,
        lines: [
          { text: '1. Read the passage.', segments: [], y: 700 },
          { text, segments: [], y: 30 },
        ],
      },
    ]);
    expect(kept.lines.map((l) => l.text)).toContain(text);
  });
});

describe('a picture under two-column choices', () => {
  /** A line at `top` (a share of the page) with segments at `[text, x in points]`. */
  const at = (top: number, parts: Array<[string, number]>): PositionedLine => ({
    line: pdf(1, 792 * (1 - top), parts),
    top,
    left: parts[0][1] / 612,
    right:
      (parts[parts.length - 1][1] + parts[parts.length - 1][0].length * 5) /
      612,
  });
  const map: PageBox = { x: 0.11, y: 0.3, width: 0.7, height: 0.27 };
  const lines = [
    at(0.2, [['1. Which statement best explains the change?', 72]]),
    at(0.23, [
      ['A) Trade moved to the sea', 90],
      ['C) Monarchs used religion to keep their', 300],
    ]),
    at(0.25, [
      ['B) Cities grew larger', 90],
      ['D) Taxes fell for most merchants', 300],
    ]),
    at(0.266, [
      ['thought on trade after the wars', 90],
      ['religion to legitimize political', 300],
    ]),
    at(0.284, [['authority', 300]]),
  ];

  it('keeps the last word of a right-hand choice out of the picture', () => {
    const [grown] = growPicturesToLabels(lines, [map]);
    expect(grown.y).toBeCloseTo(map.y);
    const placed = placePictureLines(1, lines, [grown]);
    expect(placed.map((l) => l.text)).toContain('authority');
  });

  it('still takes a one-letter label over a picture as its label', () => {
    const labelled = [...lines.slice(0, 4), at(0.284, [['A', 300]])];
    const [grown] = growPicturesToLabels(labelled, [map]);
    expect(grown.y).toBeLessThan(map.y);
  });
});

describe('a question about "the map" after the one that printed it', () => {
  it('shares the map', () => {
    const placed = placePictureLines(
      1,
      [
        {
          line: { text: '7. Use the map below to answer the question.' },
          top: 0.1,
          left: 0.1,
          right: 0.8,
        },
        {
          line: { text: 'Which empire held the western stations?' },
          top: 0.5,
          left: 0.1,
          right: 0.8,
        },
        { line: { text: 'A) Qing' }, top: 0.53, left: 0.1, right: 0.3 },
        { line: { text: 'B) Ottomans' }, top: 0.55, left: 0.1, right: 0.3 },
        {
          line: { text: '8. Why did the stations shown on the map decline?' },
          top: 0.6,
          left: 0.1,
          right: 0.8,
        },
        {
          line: { text: 'A) Sea trade grew' },
          top: 0.63,
          left: 0.1,
          right: 0.3,
        },
        { line: { text: 'B) Demand fell' }, top: 0.65, left: 0.1, right: 0.3 },
        {
          line: { text: '9. What is the capital of Peru?' },
          top: 0.7,
          left: 0.1,
          right: 0.8,
        },
        { line: { text: 'A) Lima' }, top: 0.73, left: 0.1, right: 0.3 },
        { line: { text: 'B) Quito' }, top: 0.75, left: 0.1, right: 0.3 },
      ],
      [{ x: 0.1, y: 0.15, width: 0.7, height: 0.3 }]
    );
    const { questions } = parseDocument(placed);
    expect(questions.map((q) => q.imageIds.length)).toEqual([1, 1, 0]);
  });
});
