import { describe, it, expect } from 'vitest';
import * as ts from 'typescript/ast';
import {
  expectShrinkingBaseline,
  isAllowed,
  parse,
  sourceFiles,
  type Counts,
} from './helpers/uiShapeGuard';

const SHARED_BADGES = ['components/common/StatusBadge.tsx'];
const ALLOW = 'allow-pill:';
const TAGS = new Set(
  'span div p li strong em small b td th h1 h2 h3 h4 h5 h6'.split(' ')
);

const classText = (
  node: ts.Node,
  consts: Map<string, ts.Expression>,
  depth = 0
): string => {
  if (depth > 4) return '';
  if (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node)
  )
    return node.text;
  if (ts.isIdentifier(node)) {
    const init = consts.get(node.text);
    return init ? classText(init, consts, depth + 1) : '';
  }
  const parts: string[] = [];
  node.forEachChild((child) => {
    parts.push(classText(child, consts, depth + 1));
  });
  return parts.join(' ');
};

const hasJsx = (node: ts.Node): boolean =>
  ts.isJsxElement(node) ||
  ts.isJsxSelfClosingElement(node) ||
  ts.isJsxFragment(node) ||
  !!node.forEachChild((child) => hasJsx(child) || undefined);

const hasOwnText = (el: ts.JsxElement, deep = true): boolean =>
  el.children.some((child) => {
    if (ts.isJsxText(child)) return !!child.text.trim();
    if (ts.isJsxExpression(child))
      return !!child.expression && !hasJsx(child.expression);
    return (
      deep &&
      ts.isJsxElement(child) &&
      child.openingElement.tagName.getText() === 'span' &&
      hasOwnText(child, false)
    );
  });

export const countPills = (source: ts.SourceFile): number => {
  const consts = new Map<string, ts.Expression>();
  const collect = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer)
      consts.set(n.name.text, n.initializer);
    n.forEachChild(collect);
  };
  collect(source);
  let count = 0;
  const visit = (node: ts.Node) => {
    if (
      ts.isJsxElement(node) &&
      TAGS.has(node.openingElement.tagName.getText())
    ) {
      let cls = '';
      let interactive = false;
      for (const attr of node.openingElement.attributes.properties) {
        if (!ts.isJsxAttribute(attr)) continue;
        const name = attr.name.getText();
        if (name === 'onClick') interactive = true;
        if (name === 'className' && attr.initializer)
          cls = classText(attr.initializer, consts);
      }
      if (
        !interactive &&
        /(?<![\w-])rounded-full(?![\w-])/.test(cls) &&
        /(?<![\w-])px-/.test(cls) &&
        !/(?<![\w-])fixed(?![\w-])/.test(cls) &&
        hasOwnText(node) &&
        !isAllowed(node, ALLOW)
      )
        count += 1;
    }
    node.forEachChild(visit);
  };
  visit(source);
  return count;
};

describe('pill tag guard', () => {
  it('builds text tags with the shared badge', () => {
    const current: Counts = {};
    for (const file of sourceFiles(
      ['components'],
      [
        'components/dev',
        'components/legal',
        'components/playground',
        ...SHARED_BADGES,
      ]
    )) {
      const n = countPills(parse(file));
      if (n > 0) current[file] = n;
    }
    expectShrinkingBaseline(
      'tests/fixtures/pillTagBaseline.json',
      'PILL_TAG_WRITE_BASELINE',
      current,
      'A hand-made pill tag. Use StatusBadge for something that needs attention, or plain gray text. Add "allow-pill: reason" on the line for a real exception.'
    );
  }, 60_000);

  it('catches a text pill', () => {
    const count = (jsx: string) =>
      countPills(parse('a.tsx', `const a = ${jsx};`));
    expect(count('<span className="rounded-full px-2">Live</span>')).toBe(1);
    expect(
      count('<span className={`rounded-full px-2 ${tone}`}>{label}</span>')
    ).toBe(1);
    expect(
      count('<div className="rounded-full px-2"><Icon /><span>3</span></div>')
    ).toBe(1);
    expect(count('<div className="rounded-full px-2"><Icon /></div>')).toBe(0);
    expect(count('<button className="rounded-full px-2">Go</button>')).toBe(0);
    expect(count('<span className="rounded-full h-2 w-2" />')).toBe(0);
    expect(count('<div className="fixed rounded-full px-4">Saved</div>')).toBe(
      0
    );
  });
});
