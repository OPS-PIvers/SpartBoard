/**
 * A biology test that read almost right without AI: a diagram printed above
 * question 1 "for the entire test", and a fill-in blank drawn as a line.
 * Fixtures are synthetic and copy only the layout.
 */
import { describe, it, expect } from 'vitest';
import {
  layoutPage,
  type LayoutItem,
} from '@/utils/quizDocumentImport/pdfLayout';
import { parseDocument } from '@/utils/quizDocumentImport/parseQuestions';
import type { DocLine } from '@/utils/quizDocumentImport/types';

const plain = (text: string): DocLine[] =>
  text.split('\n').map((t) => ({ text: t }));
const picture = (id: string): DocLine => ({ text: '', imageIds: [id] });

const item = (
  str: string,
  x: number,
  y: number,
  fontSize = 12,
  width = str.length * fontSize * 0.5
): LayoutItem => ({ str, x, y, width, fontSize });

describe('a picture above question 1', () => {
  it('goes with every question when the test says to use it throughout', () => {
    const { questions } = parseDocument([
      ...plain(
        'Test Cell Growth and Division\nMultiple choice: Choose the letter of the answer\nStages of Mitosis: use this diagram for the entire test as needed'
      ),
      picture('stages'),
      ...plain('1. What divides first?\na. nucleus\nb. cytoplasm'),
      ...plain('2. Refer to the table: the ratio\na. falls\nb. rises'),
      picture('table'),
      ...plain('3. Which comes last?\na. telophase\nb. prophase'),
    ]);
    expect(questions.map((q) => q.imageIds)).toEqual([
      ['stages'],
      ['table', 'stages'],
      ['stages'],
    ]);
  });

  it('reads the cue in either order', () => {
    const { questions } = parseDocument([
      ...plain('For all questions, refer to the chart below.'),
      picture('chart'),
      ...plain('1. One?\na. yes\nb. no\n2. Two?\na. yes\nb. no'),
    ]);
    expect(questions.map((q) => q.imageIds)).toEqual([['chart'], ['chart']]);
  });

  it('stays off the questions when nothing says to use it, like a school logo', () => {
    const { questions } = parseDocument([
      picture('logo'),
      ...plain('Unit 3 Test\n1. One?\na. yes\nb. no\n2. Two?\na. yes\nb. no'),
    ]);
    expect(questions.map((q) => q.imageIds)).toEqual([[], []]);
  });
});

describe('a blank drawn as a line', () => {
  it('writes a bare rule after the words as ____', () => {
    const [line] = layoutPage(
      [
        item(
          '24. Cells growing and dividing at an uncontrolled rate is',
          36,
          500,
          12,
          250
        ),
      ],
      [{ x0: 290, x1: 360, y: 499 }]
    );
    expect(line.text).toBe(
      '24. Cells growing and dividing at an uncontrolled rate is ____'
    );
  });

  it('writes a rule between words as ____ in its place', () => {
    const [line] = layoutPage(
      [
        item('12. The property known as', 36, 500, 12, 140),
        item('.', 230, 500, 12, 3),
      ],
      [{ x0: 180, x1: 229, y: 499 }]
    );
    expect(line.text).toBe('12. The property known as ____.');
  });

  it('leaves an underlined word alone', () => {
    const [line] = layoutPage(
      [
        item('a cell undergoes', 36, 500, 12, 90),
        item('mitosis', 130, 500, 12, 40),
      ],
      [{ x0: 130, x1: 170, y: 498.5 }]
    );
    expect(line.text).toBe('a cell undergoes mitosis');
  });

  it('leaves a table rule far from the words alone', () => {
    const [line] = layoutPage(
      [
        item(
          '2. Refer to the table: as a cell gets bigger, the',
          36,
          500,
          12,
          210
        ),
      ],
      [{ x0: 300, x1: 560, y: 499 }]
    );
    expect(line.text).toBe('2. Refer to the table: as a cell gets bigger, the');
  });

  it('leaves a fraction bar beside words alone', () => {
    const text = layoutPage(
      [
        item('Area =', 36, 500, 12, 36),
        item('3', 80, 506, 12, 6),
        item('4', 80, 492, 12, 6),
      ],
      [{ x0: 78, x1: 90, y: 501 }]
    )
      .map((l) => l.text)
      .join('\n');
    expect(text).not.toContain('____');
  });

  it('leaves an unstacked bar with a number over it alone', () => {
    const text = layoutPage(
      [item('Area =', 36, 500, 12, 36), item('3', 80, 504, 12, 6)],
      [{ x0: 78, x1: 90, y: 499.5 }]
    )
      .map((l) => l.text)
      .join('\n');
    expect(text).not.toContain('____');
  });
});
