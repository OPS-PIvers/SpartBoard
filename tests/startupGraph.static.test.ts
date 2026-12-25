import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXTENSIONS = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

const resolveSource = (spec: string, from: string): string | null => {
  const base = spec.startsWith('@/')
    ? join(root, spec.slice(2))
    : spec.startsWith('.')
      ? join(dirname(from), spec)
      : null;
  if (!base) return null;
  const hit = EXTENSIONS.map((ext) => base + ext).find(
    (path) => existsSync(path) && statSync(path).isFile()
  );
  return hit && /\.tsx?$/.test(hit) ? hit : null;
};

const loadedImports = (path: string): string[] => {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest
  );
  return source.statements.flatMap((statement) => {
    let typeOnly = false;
    let spec: ts.Expression | undefined;
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      const named = clause?.namedBindings;
      typeOnly =
        clause?.phaseModifier === ts.SyntaxKind.TypeKeyword ||
        (!!named &&
          !clause?.name &&
          ts.isNamedImports(named) &&
          named.elements.every((e) => e.isTypeOnly));
      spec = statement.moduleSpecifier;
    } else if (ts.isExportDeclaration(statement)) {
      typeOnly = statement.isTypeOnly;
      spec = statement.moduleSpecifier;
    }
    if (typeOnly || !spec || !ts.isStringLiteral(spec)) return [];
    const target = resolveSource(spec.text, path);
    return target ? [target] : [];
  });
};

const importChains = (entries: string[]): Map<string, string> => {
  const chains = new Map<string, string>();
  const queue = entries.map((entry) => join(root, entry));
  queue.forEach((path) => chains.set(path, relative(root, path)));
  for (const path of queue) {
    for (const next of loadedImports(path)) {
      if (chains.has(next)) continue;
      chains.set(next, `${chains.get(path)} > ${relative(root, next)}`);
      queue.push(next);
    }
  }
  return chains;
};

describe('code every student and staff page downloads first', () => {
  const chains = importChains(['index.tsx']);
  const chainTo = (file: string) => chains.get(join(root, file)) ?? null;

  it('follows imports from index.tsx', () => {
    expect(chainTo('context/AuthContext.tsx')).not.toBeNull();
    expect(chainTo('components/layout/ForceReloadWatcher.tsx')).not.toBeNull();
  });

  it.each([
    'components/layout/TeacherApp.tsx',
    'context/DashboardContext.tsx',
    'hooks/useQuizSession.ts',
    'hooks/useGuidedLearning.ts',
  ])('leaves out the teacher file %s', (file) => {
    expect(chainTo(file)).toBeNull();
  });

  it('leaves out the live tour registry (use config/tourAttrs)', () => {
    expect(chainTo('config/tourAnchors.ts')).toBeNull();
  });
});

describe('teacher app boundary', () => {
  it('has its own key, so signing out unmounts the board at once', () => {
    expect(readFileSync(join(root, 'App.tsx'), 'utf8')).toMatch(
      /<Suspense key="teacher" [^\n]*>\s*<TeacherApp/
    );
  });
});

describe('code every board downloads first', () => {
  const chains = importChains([
    'components/layout/DashboardView.tsx',
    'components/import/ImportScreenHost.tsx',
  ]);

  it('follows imports into the import screen', () => {
    expect(chains.has(join(root, 'components/import/importTargets.ts'))).toBe(
      true
    );
    expect(
      chains.has(join(root, 'components/import/RubricImportFlow.tsx'))
    ).toBe(true);
  });

  it.each([
    'utils/quizDocumentImport/parseQuestions.ts',
    'utils/notebookImport.ts',
    'utils/import/rubricRead.ts',
    'utils/import/pageImages.ts',
  ])('leaves out the import parser %s', (file) => {
    expect(chains.get(join(root, file)) ?? null).toBeNull();
  });

  it('leaves out jszip', () => {
    const users = [...chains]
      .filter(([path]) =>
        /^import\s(?!type\b)[^;]*['"]jszip['"]/m.test(
          readFileSync(path, 'utf8')
        )
      )
      .map(([, chain]) => chain);
    expect(users).toEqual([]);
  });
});
