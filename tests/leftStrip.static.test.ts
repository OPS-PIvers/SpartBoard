import { describe, it, expect } from 'vitest';
import * as ts from 'typescript/ast';
import {
  expectShrinkingBaseline,
  isAllowed,
  parse,
  sourceFiles,
  type Counts,
} from './helpers/uiShapeGuard';

const TIMELINE_RAIL = 'components/activityWall/render/TimelineLayout.tsx';
const ALLOW = 'allow-left-strip:';

const WIDE_BORDER =
  /(?<![\w-])border-[ls]-(?:[248]|\[(?:[2-9]|\d{2,})(?:\.\d+)?px\]|\[0?\.\d+r?em\])(?![\w-])/;
const CSS_BORDER =
  /border-left(?:-width)?\s*:\s*(?:[2-9]|\d{2,})(?:\.\d+)?px(?![^;]*transparent)/;
const NARROW = /(?<![\w-])w-(?:px|0\.5|1|1\.5|\[[1-6]px\])(?![\w-])/;
const TALL =
  /(?<![\w-])(?:inset-y-|h-full|top-\S+[^]*bottom-|bottom-\S+[^]*top-)/;

export const isStripClass = (value: string): boolean => {
  if (CSS_BORDER.test(value)) return true;
  if (WIDE_BORDER.test(value) && !/(?<![\w-])[hw]-0(?![\w.-])/.test(value))
    return true;
  return (
    /(?<![\w-])left-0(?![\w.-])/.test(value) &&
    NARROW.test(value) &&
    TALL.test(value)
  );
};

const isThinValue = (value: ts.Expression): boolean => {
  if (ts.isStringLiteral(value)) return /^(?:none|0|[01]px\b)/.test(value.text);
  if (ts.isNumericLiteral(value)) return Number(value.text) <= 1;
  if (ts.isTemplateExpression(value))
    return /^(?:0|1px)\b/.test(value.head.text);
  if (ts.isConditionalExpression(value))
    return isThinValue(value.whenTrue) && isThinValue(value.whenFalse);
  return ts.isIdentifier(value) && value.text === 'undefined';
};

const isCaret = (node: ts.PropertyAssignment) =>
  node.initializer.getText().includes('transparent') ||
  (ts.isObjectLiteralExpression(node.parent) &&
    node.parent.properties.some(
      (p) =>
        ts.isPropertyAssignment(p) &&
        /^border(?:Top|Bottom)/.test(p.name.getText()) &&
        p.initializer.getText().includes('transparent')
    ));

export const countStrips = (source: ts.SourceFile): number => {
  let n = 0;
  const visit = (node: ts.Node) => {
    const hit =
      ((ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)) &&
        isStripClass(node.text)) ||
      (ts.isPropertyAssignment(node) &&
        /^['"]?borderLeft(?:Width)?['"]?$/.test(node.name.getText()) &&
        !isThinValue(node.initializer) &&
        !isCaret(node));
    if (hit && !isAllowed(node, ALLOW)) n += 1;
    node.forEachChild(visit);
  };
  visit(source);
  return n;
};

describe('left strip guard', () => {
  it('draws no strip down the left of a card', () => {
    const current: Counts = {};
    for (const file of sourceFiles(
      ['components', 'config', 'utils'],
      ['components/dev', TIMELINE_RAIL],
      /\.tsx?$/
    )) {
      const n = countStrips(parse(file));
      if (n > 0) current[file] = n;
    }
    expectShrinkingBaseline(
      'tests/fixtures/leftStripBaseline.json',
      'LEFT_STRIP_WRITE_BASELINE',
      current,
      'No strip down the left of a card, row or quote. Tint the card instead (categoryTint). Add "allow-left-strip: reason" on the line for a real exception.'
    );
  }, 60_000);

  it('catches each strip', () => {
    for (const cls of [
      'border-l-2 border-red-500',
      'sm:border-l-4',
      'border-l-[3px]',
      'border-left: 4px solid red',
      'absolute left-0 inset-y-0 w-1',
      'absolute left-0 top-0 bottom-0 w-[6px]',
      'absolute left-0 top-0 h-full w-1.5',
    ])
      expect(isStripClass(cls), cls).toBe(true);
    for (const cls of [
      'border-l border-slate-200',
      'border-l-0',
      'h-0 w-0 border-l-8 border-t-8',
      'absolute left-0 bottom-0 w-px h-px opacity-0',
      'sticky left-0 top-0 w-px',
      'absolute left-0 inset-y-0 w-10',
    ])
      expect(isStripClass(cls), cls).toBe(false);
    const styles = parse(
      'a.tsx',
      `const a = { borderLeft: '4px solid red' };
       const b = { borderLeftWidth: size };
       const c = { borderLeft: on ? '1px solid red' : undefined };`
    );
    expect(countStrips(styles)).toBe(2);
    const carets = parse(
      'a.tsx',
      `const a = { borderLeft: '6px solid transparent', borderTop: '6px solid red' };
       const b = { borderLeft: '8px solid red', borderTop: '6px solid transparent' };
       const c = 'border-left: 6px solid transparent';`
    );
    expect(countStrips(carets)).toBe(0);
  });
});
