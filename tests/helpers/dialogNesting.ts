import { existsSync, statSync } from 'fs';
import { dirname, join } from 'path';
import * as ts from 'typescript/ast';
import { isAllowed, repoRoot, toRel, type Counts } from './uiShapeGuard';

const SHELLS = new Set([
  'components/common/Modal.tsx#Modal',
  'components/common/EditorModalShell.tsx#EditorModalShell',
]);
const IMAGE_PICKER =
  'components/common/imagePicker/ImagePicker.tsx#ImagePicker';
const OPENERS = new Set([
  IMAGE_PICKER,
  'components/common/ImageLightbox.tsx#ImageLightbox',
  'components/common/AIGeneratorOverlay.tsx#AIGeneratorOverlay',
  'components/common/library/importer/ImportWizard.tsx#AiAssistOverlay',
  'components/widgets/GuidedLearning/components/GuidedLearningAIGenerator.tsx#GuidedLearningAIGenerator',
]);
const NOT_DIALOGS = new Set([
  'components/common/DialogContainer.tsx',
  'components/common/FullPageDialog.tsx',
]);
export const ALLOW_NESTED = 'allow-nested-dialog:';

interface Ref {
  path: string;
  name: string;
}

interface Module {
  components: Map<string, ts.Node>;
  imports: Map<string, Ref>;
  exports: Map<string, Ref>;
  stars: string[];
}

const resolvePath = (from: string, spec: string, has: Set<string>) => {
  if (!spec.startsWith('.') && !spec.startsWith('@/')) return null;
  const base = spec.startsWith('@/')
    ? spec.slice(2)
    : toRel(join(repoRoot, dirname(from), spec));
  const found = [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    `${base}/index.tsx`,
    `${base}/index.ts`,
  ].find(
    (p) =>
      has.has(p) ||
      (existsSync(join(repoRoot, p)) && statSync(join(repoRoot, p)).isFile())
  );
  return found ?? null;
};

const lazyTarget = (init: ts.Expression) => {
  if (
    !ts.isCallExpression(init) ||
    !/(^|\.)lazy[A-Za-z]*$/.test(init.expression.getText())
  )
    return null;
  let spec: string | null = null;
  let name = 'default';
  const walk = (n: ts.Node) => {
    if (
      ts.isCallExpression(n) &&
      n.expression.kind === ts.SyntaxKind.ImportKeyword &&
      ts.isStringLiteral(n.arguments[0])
    )
      spec = n.arguments[0].text;
    if (
      ts.isPropertyAssignment(n) &&
      n.name.getText() === 'default' &&
      ts.isPropertyAccessExpression(n.initializer)
    )
      name = n.initializer.name.text;
    if (
      ts.isCallExpression(n) &&
      n.expression.getText() === 'lazyNamed' &&
      n.arguments[1] &&
      ts.isStringLiteral(n.arguments[1])
    )
      name = n.arguments[1].text;
    n.forEachChild(walk);
  };
  walk(init);
  return spec ? { spec: spec as string, name } : null;
};

const isExported = (n: ts.Statement) =>
  ts.canHaveModifiers(n) &&
  !!n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

const isDefault = (n: ts.Statement) =>
  ts.canHaveModifiers(n) &&
  !!n.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);

const readModule = (source: ts.SourceFile, paths: Set<string>): Module => {
  const path = toRel(source.fileName);
  const mod: Module = {
    components: new Map(),
    imports: new Map(),
    exports: new Map(),
    stars: [],
  };
  const declare = (name: string, node: ts.Node, statement: ts.Statement) => {
    mod.components.set(name, node);
    if (isExported(statement))
      mod.exports.set(isDefault(statement) ? 'default' : name, { path, name });
  };
  for (const st of source.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
      const target = resolvePath(path, st.moduleSpecifier.text, paths);
      const clause = st.importClause;
      if (!target || !clause) continue;
      if (clause.name)
        mod.imports.set(clause.name.text, { path: target, name: 'default' });
      if (clause.namedBindings && ts.isNamedImports(clause.namedBindings))
        for (const e of clause.namedBindings.elements)
          mod.imports.set(e.name.text, {
            path: target,
            name: (e.propertyName ?? e.name).text,
          });
    } else if (
      (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) &&
      st.name
    ) {
      declare(st.name.text, st, st);
    } else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer) continue;
        const lazy = lazyTarget(d.initializer);
        const target = lazy && resolvePath(path, lazy.spec, paths);
        if (lazy && target) {
          const ref = { path: target, name: lazy.name };
          mod.imports.set(d.name.text, ref);
          if (isExported(st)) mod.exports.set(d.name.text, ref);
        } else declare(d.name.text, d, st);
      }
    }
  }
  for (const st of source.statements) {
    if (ts.isExportAssignment(st) && ts.isIdentifier(st.expression)) {
      const name = st.expression.text;
      mod.exports.set('default', mod.imports.get(name) ?? { path, name });
    }
    if (!ts.isExportDeclaration(st)) continue;
    const spec =
      st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)
        ? resolvePath(path, st.moduleSpecifier.text, paths)
        : null;
    if (!st.exportClause) {
      if (spec) mod.stars.push(spec);
    } else if (ts.isNamedExports(st.exportClause)) {
      for (const e of st.exportClause.elements) {
        const local = (e.propertyName ?? e.name).text;
        mod.exports.set(
          e.name.text,
          spec
            ? { path: spec, name: local }
            : (mod.imports.get(local) ?? { path, name: local })
        );
      }
    }
  }
  return mod;
};

type Element = ts.JsxElement | ts.JsxSelfClosingElement;

const tagOf = (el: Element) =>
  (ts.isJsxElement(el) ? el.openingElement : el).tagName.getText();

const isElement = (n: ts.Node): n is Element =>
  ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n);

const isInlineField = (el: Element) => {
  const layout = (
    ts.isJsxElement(el) ? el.openingElement : el
  ).attributes.properties.find(
    (a): a is ts.JsxAttribute =>
      ts.isJsxAttribute(a) && a.name.getText() === 'layout'
  )?.initializer;
  return !layout || (ts.isStringLiteral(layout) && layout.text === 'field');
};

const isStyled = (el: ts.JsxElement) =>
  el.openingElement.attributes.properties.some(
    (a) => ts.isJsxAttribute(a) && /^(className|style)$/.test(a.name.getText())
  );

export const findNestedDialogs = (sources: ts.SourceFile[]): Counts => {
  const paths = new Set(sources.map((s) => toRel(s.fileName)));
  const modules = new Map<string, Module>(
    sources.map((s) => [toRel(s.fileName), readModule(s, paths)])
  );

  const exported = (ref: Ref, seen = new Set<string>()): string | null => {
    const key = `${ref.path}#${ref.name}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const mod = modules.get(ref.path);
    if (!mod) return SHELLS.has(key) ? key : null;
    const next = mod.exports.get(ref.name);
    if (next) {
      if (next.path === ref.path && mod.components.has(next.name))
        return `${next.path}#${next.name}`;
      return exported(next, seen);
    }
    for (const star of mod.stars) {
      const found = exported({ path: star, name: ref.name }, seen);
      if (found) return found;
    }
    return SHELLS.has(key) ? key : null;
  };

  const local = (path: string, name: string): string | null => {
    const mod = modules.get(path);
    if (!mod) return null;
    if (mod.components.has(name)) return `${path}#${name}`;
    const ref = mod.imports.get(name);
    return ref ? exported(ref) : null;
  };

  const components = new Map<string, { path: string; node: ts.Node }>();
  for (const [path, mod] of modules)
    for (const [name, node] of mod.components)
      components.set(`${path}#${name}`, { path, node });

  const opens = (path: string, el: Element): boolean => {
    const target = local(path, tagOf(el));
    return !!target && isDialog(target);
  };
  const roots = (path: string, expr: ts.Node): Element[] => {
    if (ts.isParenthesizedExpression(expr)) return roots(path, expr.expression);
    if (ts.isConditionalExpression(expr))
      return [...roots(path, expr.whenTrue), ...roots(path, expr.whenFalse)];
    if (ts.isBinaryExpression(expr)) return roots(path, expr.right);
    if (
      ts.isCallExpression(expr) &&
      /(^|\.)createPortal$/.test(expr.expression.getText())
    )
      return roots(path, expr.arguments[0]);
    const onlyDialogs = (node: ts.JsxElement | ts.JsxFragment) => {
      const each = node.children
        .filter(isElement)
        .map((child) => roots(path, child).filter((el) => opens(path, el)));
      if (!each.every((found) => found.length > 0)) return [];
      const stacked = each.flat();
      const shell = stacked.find((el) =>
        SHELLS.has(local(path, tagOf(el)) ?? '')
      );
      return stacked.length ? [shell ?? stacked[stacked.length - 1]] : [];
    };
    if (ts.isJsxFragment(expr)) return onlyDialogs(expr);
    if (!isElement(expr)) return [];
    const tag = tagOf(expr);
    if (/^[a-z]/.test(tag) && !tag.includes('.'))
      return ts.isJsxElement(expr) && !isStyled(expr) ? onlyDialogs(expr) : [];
    if (local(path, tag)) return [expr];
    return ts.isJsxElement(expr) ? onlyDialogs(expr) : [];
  };

  const returned = (node: ts.Node): ts.Expression[] => {
    const out: ts.Expression[] = [];
    let fn: ts.Node | undefined = node;
    if (ts.isVariableDeclaration(node)) {
      fn = node.initializer;
      while (fn && ts.isCallExpression(fn)) fn = fn.arguments[0];
    }
    if (!fn) return out;
    if (ts.isArrowFunction(fn) && !ts.isBlock(fn.body)) return [fn.body];
    const walk = (n: ts.Node) => {
      if (ts.isReturnStatement(n) && n.expression) out.push(n.expression);
      if (!ts.isFunctionLike(n)) n.forEachChild(walk);
    };
    if (
      (ts.isArrowFunction(fn) ||
        ts.isFunctionExpression(fn) ||
        ts.isFunctionDeclaration(fn)) &&
      fn.body
    )
      fn.body.forEachChild(walk);
    return out;
  };

  const splitBranches = (expr: ts.Expression): ts.Expression[] => {
    if (ts.isParenthesizedExpression(expr))
      return splitBranches(expr.expression);
    if (ts.isConditionalExpression(expr))
      return [
        ...splitBranches(expr.whenTrue),
        ...splitBranches(expr.whenFalse),
      ];
    return [expr];
  };
  const isNothing = (expr: ts.Expression) =>
    expr.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isIdentifier(expr) && expr.text === 'undefined');

  const rootCache = new Map<string, Element[]>();
  const dialogRoots = (key: string): Element[] => {
    const cached = rootCache.get(key);
    if (cached) return cached;
    rootCache.set(key, []);
    const found = components.get(key);
    if (!found || NOT_DIALOGS.has(found.path)) return [];
    if (!/#[A-Z]/.test(key)) return [];
    const returns = returned(found.node)
      .flatMap(splitBranches)
      .filter((e) => !isNothing(e))
      .map((e) => roots(found.path, e).filter((el) => opens(found.path, el)));
    const result = returns.at(-1)?.length ? returns.flat() : [];
    rootCache.set(key, result);
    return result;
  };
  const isDialog = (key: string): boolean =>
    SHELLS.has(key) || dialogRoots(key).length > 0;

  const content = new Set<string>();
  const queue: string[] = [];
  const addContent = (key: string) => {
    if (content.has(key) || isDialog(key)) return;
    content.add(key);
    queue.push(key);
  };

  const nested = new Map<ts.Node, string>();
  const scan = (path: string, node: ts.Node, inside: boolean) => {
    let within = inside;
    if (isElement(node)) {
      const target = local(path, tagOf(node));
      const opener =
        !!target &&
        OPENERS.has(target) &&
        !(target === IMAGE_PICKER && isInlineField(node));
      if (target && (opener || isDialog(target))) {
        const isRoot = [...rootCache.values()].some((r) => r.includes(node));
        if (inside && !isRoot && !isAllowed(node, ALLOW_NESTED))
          nested.set(node, `${path} <${tagOf(node)}>`);
        within = true;
      } else if (target && inside && !OPENERS.has(target)) addContent(target);
    } else if (
      inside &&
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression)
    ) {
      const target = local(path, node.expression.text);
      if (target) addContent(target);
    }
    if (
      inside &&
      ts.isCallExpression(node) &&
      /(^|\.)(memo|forwardRef)$/.test(node.expression.getText()) &&
      node.arguments[0] &&
      ts.isIdentifier(node.arguments[0])
    ) {
      const target = local(path, node.arguments[0].text);
      if (target) addContent(target);
    }
    node.forEachChild((child) => scan(path, child, within));
  };

  const dialogs = new Set([...components.keys()].filter(isDialog));
  for (const [key, { path, node }] of components)
    if (!SHELLS.has(key))
      scan(path, node, dialogs.has(key) || OPENERS.has(key));
  for (let i = 0; i < queue.length; i++) {
    const found = components.get(queue[i]);
    if (found) scan(found.path, found.node, true);
  }

  const counts: Counts = {};
  for (const label of nested.values()) counts[label] = (counts[label] ?? 0) + 1;
  return counts;
};
