import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rulesDir = resolve(__dirname, 'rules');

const PROJECT_ID_DECL = /^const PROJECT_ID = '([^']+)';$/gm;

const STORAGE_EMULATOR_PROJECT = 'demo-spartboard-rules';
const WORKER_PROJECT_PREFIX = 'rules-worker-';
const isStorageSuite = (source: string) => /storage:\s*\{/.test(source);

function initEnvCall(source: string): string[] {
  const start = source.indexOf('initializeTestEnvironment(');
  if (start === -1) return [];
  let depth = 0;
  for (let i = source.indexOf('(', start); i < source.length; i += 1) {
    if (source[i] === '(') depth += 1;
    else if (source[i] === ')') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i).split('\n');
    }
  }
  return source.slice(start).split('\n');
}

const suites = readdirSync(rulesDir)
  .filter((name) => name.endsWith('.test.ts'))
  .sort()
  .map((name) => {
    const source = readFileSync(resolve(rulesDir, name), 'utf-8');
    return {
      name,
      projectIds: [...source.matchAll(PROJECT_ID_DECL)].map(
        (match) => match[1]
      ),
      storage: isStorageSuite(source),
      sharesWorkerProject:
        source.includes('startFirestoreRulesEnv()') &&
        !source.includes('initializeTestEnvironment('),
      hasLiteralProjectId: initEnvCall(source).some(
        (line) =>
          line.includes('projectId:') && !line.includes('projectId: PROJECT_ID')
      ),
    };
  });

describe('Firestore rules suites: emulator project isolation', () => {
  it('finds the rules suites', () => {
    expect(suites.length).toBeGreaterThan(0);
  });

  it('declares exactly one PROJECT_ID per suite, or none when it shares the worker project', () => {
    const offenders = suites
      .filter(
        (suite) =>
          suite.projectIds.length !== (suite.sharesWorkerProject ? 0 : 1)
      )
      .map((suite) => suite.name);
    expect(offenders).toEqual([]);
  });

  it('never points initializeTestEnvironment at a literal project id', () => {
    const offenders = suites
      .filter((suite) => suite.hasLiteralProjectId)
      .map((suite) => suite.name);
    expect(offenders).toEqual([]);
  });

  it('keys the shared project by worker, so files running side by side never clear each other', () => {
    const helper = readFileSync(
      resolve(rulesDir, 'firestoreRulesEnv.ts'),
      'utf-8'
    );
    expect(helper).toContain(
      `\`${WORKER_PROJECT_PREFIX}\${process.env.VITEST_POOL_ID`
    );
    const offenders = suites
      .filter((suite) =>
        suite.projectIds.some((id) => id.startsWith(WORKER_PROJECT_PREFIX))
      )
      .map((suite) => suite.name);
    expect(offenders).toEqual([]);
  });

  it('gives every other suite a project id no other suite uses', () => {
    const owners = new Map<string, string[]>();
    for (const suite of suites) {
      for (const id of suite.projectIds) {
        if (suite.storage && id === STORAGE_EMULATOR_PROJECT) continue;
        owners.set(id, [...(owners.get(id) ?? []), suite.name]);
      }
    }

    const shared = [...owners.entries()]
      .filter(([, files]) => files.length > 1)
      .map(([id, files]) => `${id}: ${files.join(', ')}`);

    expect(shared).toEqual([]);
  });

  it('lets only Storage suites use the Storage emulator project', () => {
    const offenders = suites
      .filter(
        (suite) =>
          !suite.storage && suite.projectIds.includes(STORAGE_EMULATOR_PROJECT)
      )
      .map((suite) => suite.name);
    expect(offenders).toEqual([]);
  });
});

describe('the literal-project-id scan', () => {
  const scan = (source: string) =>
    initEnvCall(source).some(
      (line) =>
        line.includes('projectId:') && !line.includes('projectId: PROJECT_ID')
    );

  it('still catches a literal in the call it guards', () => {
    expect(
      scan("await initializeTestEnvironment({ projectId: 'hard-coded' });")
    ).toBe(true);
  });

  it('ignores a projectId field in seed data outside the call', () => {
    expect(
      scan(
        [
          "const run = { projectId: 'project-1' };",
          'await initializeTestEnvironment({',
          '  projectId: PROJECT_ID,',
          "  firestore: { rules: 'x' },",
          '});',
        ].join('\n')
      )
    ).toBe(false);
  });
});
