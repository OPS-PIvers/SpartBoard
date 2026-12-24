import { describe, expect, it } from 'vitest';
import {
  DocxNumbering,
  formatNumber,
} from '@/utils/quizDocumentImport/docxNumbering';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const wrap = (tag: string, body: string) =>
  `<w:${tag} xmlns:w="${W}">${body}</w:${tag}>`;

const lvl = (ilvl: number, fmt: string, text: string, start?: number) =>
  `<w:lvl w:ilvl="${ilvl}">${
    start === undefined ? '' : `<w:start w:val="${start}"/>`
  }<w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/></w:lvl>`;
const abstractNum = (id: number, levels: string) =>
  `<w:abstractNum w:abstractNumId="${id}">${levels}</w:abstractNum>`;
const num = (id: number, abstractId: number, extra = '') =>
  `<w:num w:numId="${id}"><w:abstractNumId w:val="${abstractId}"/>${extra}</w:num>`;
const override = (ilvl: number, start: number) =>
  `<w:lvlOverride w:ilvl="${ilvl}"><w:startOverride w:val="${start}"/></w:lvlOverride>`;
const style = (
  id: string,
  { numId, ilvl, basedOn }: Record<string, string | number | undefined>
) =>
  `<w:style w:styleId="${id}">${
    basedOn === undefined ? '' : `<w:basedOn w:val="${basedOn}"/>`
  }<w:pPr><w:numPr>${ilvl === undefined ? '' : `<w:ilvl w:val="${ilvl}"/>`}${
    numId === undefined ? '' : `<w:numId w:val="${numId}"/>`
  }</w:numPr></w:pPr></w:style>`;

const paragraph = (pPr: string): Element =>
  new DOMParser().parseFromString(
    wrap('p', `<w:pPr>${pPr}</w:pPr>`),
    'application/xml'
  ).documentElement;
const item = (numId: number, ilvl?: number) =>
  paragraph(
    `<w:numPr>${
      ilvl === undefined ? '' : `<w:ilvl w:val="${ilvl}"/>`
    }<w:numId w:val="${numId}"/></w:numPr>`
  );
const styled = (styleId: string, numPr = '') =>
  paragraph(`<w:pStyle w:val="${styleId}"/>${numPr}`);

const outline = abstractNum(
  0,
  lvl(0, 'decimal', '%1.') +
    lvl(1, 'lowerLetter', '%1.%2)') +
    lvl(2, 'lowerRoman', '%3.')
);

const numbering = (body: string, styles?: string) =>
  new DocxNumbering({
    numberingXml: wrap('numbering', body),
    ...(styles ? { stylesXml: wrap('styles', styles) } : {}),
  });

describe('formatNumber', () => {
  it.each([
    [1, 'lowerLetter', 'a'],
    [26, 'lowerLetter', 'z'],
    [27, 'lowerLetter', 'aa'],
    [53, 'upperLetter', 'AAA'],
    [0, 'lowerLetter', ''],
    [4, 'lowerRoman', 'iv'],
    [1994, 'upperRoman', 'MCMXCIV'],
    [0, 'upperRoman', ''],
    [9, 'decimalZero', '09'],
    [10, 'decimalZero', '10'],
    [7, 'ordinalText', '7'],
  ])('formats %i as %s', (n, fmt, expected) => {
    expect(formatNumber(n, fmt)).toBe(expected);
  });
});

describe('DocxNumbering', () => {
  it('returns no prefix without numbering parts', () => {
    expect(new DocxNumbering({}).prefixFor(item(1))).toBe('');
  });

  it('returns no prefix for unreadable numbering XML', () => {
    const broken = new DocxNumbering({
      numberingXml: '<w:numbering',
      stylesXml: '<w:styles',
    });
    expect(broken.prefixFor(item(1))).toBe('');
  });

  it('returns no prefix when the list, its definition or its level is missing', () => {
    const n = numbering(outline + num(1, 0) + num(2, 9));
    expect(n.prefixFor(paragraph(''))).toBe('');
    expect(n.prefixFor(item(5))).toBe('');
    expect(n.prefixFor(item(2))).toBe('');
    expect(n.prefixFor(item(1, 8))).toBe('');
    expect(n.prefixFor(item(1))).toBe('1.');
  });

  it('restarts deeper levels after a shallower one', () => {
    const n = numbering(outline + num(1, 0));
    const seen = [0, 1, 1, 2, 2, 1, 2, 0, 1].map((l) =>
      n.prefixFor(item(1, l))
    );
    expect(seen).toEqual([
      '1.',
      '1.a)',
      '1.b)',
      'i.',
      'ii.',
      '1.c)',
      'i.',
      '2.',
      '2.a)',
    ]);
  });

  it('uses a parent level start when the list opens at a deeper level', () => {
    const n = numbering(
      abstractNum(
        0,
        lvl(0, 'upperRoman', '%1.', 3) + lvl(1, 'decimal', '%1-%2')
      ) + num(1, 0)
    );
    expect(n.prefixFor(item(1, 1))).toBe('III-1');
    expect(n.prefixFor(item(1, 0))).toBe('III.');
  });

  it('continues one count across lists that share a definition', () => {
    const n = numbering(outline + num(1, 0) + num(2, 0));
    expect(n.prefixFor(item(1))).toBe('1.');
    expect(n.prefixFor(item(2))).toBe('2.');
  });

  it('counts a list with a start override on its own', () => {
    const n = numbering(
      outline + num(1, 0) + num(2, 0, override(0, 5) + '<w:lvlOverride/>')
    );
    expect(n.prefixFor(item(1))).toBe('1.');
    expect(n.prefixFor(item(2))).toBe('5.');
    expect(n.prefixFor(item(2))).toBe('6.');
    expect(n.prefixFor(item(1))).toBe('2.');
  });

  it('drops bullet and hidden levels from the prefix', () => {
    const n = numbering(
      abstractNum(
        0,
        lvl(0, 'bullet', '•') + lvl(1, 'decimal', '%1%2.') + lvl(2, 'none', 'x')
      ) + num(1, 0)
    );
    expect(n.prefixFor(item(1, 0))).toBe('');
    expect(n.prefixFor(item(1, 1))).toBe('1.');
    expect(n.prefixFor(item(1, 2))).toBe('');
  });

  it('takes numbering from a style and the styles it is based on', () => {
    const n = numbering(
      outline + num(1, 0),
      style('Base', { numId: 1 }) +
        style('Sub', { ilvl: 1, basedOn: 'Base' }) +
        style('Leaf', { basedOn: 'Sub' })
    );
    expect(n.prefixFor(styled('Base'))).toBe('1.');
    expect(n.prefixFor(styled('Leaf'))).toBe('1.a)');
  });

  it('lets the paragraph override its style', () => {
    const n = numbering(outline + num(1, 0), style('List', { numId: 1 }));
    expect(
      n.prefixFor(styled('List', '<w:numPr><w:numId w:val="0"/></w:numPr>'))
    ).toBe('');
    expect(
      n.prefixFor(styled('List', '<w:numPr><w:ilvl w:val="1"/></w:numPr>'))
    ).toBe('1.a)');
  });

  it('stops on a style that is based on itself or on a missing style', () => {
    const n = numbering(
      outline + num(1, 0),
      style('A', { basedOn: 'B' }) +
        style('B', { basedOn: 'A' }) +
        style('C', { basedOn: 'Gone', numId: 1 })
    );
    expect(n.prefixFor(styled('A'))).toBe('');
    expect(n.prefixFor(styled('C'))).toBe('1.');
    expect(n.prefixFor(styled('Unknown'))).toBe('');
  });
});
