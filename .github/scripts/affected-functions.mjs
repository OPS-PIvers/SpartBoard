#!/usr/bin/env node

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const repoRoot = resolve(process.argv[2] ?? '.');
const srcRoot = join(repoRoot, 'functions', 'src');
const indexFile = join(srcRoot, 'index.ts');

const MAX_NAMED_SHARE = 0.75;

const NO_RUNTIME_EFFECT = [
  /\.(test|spec)\.ts$/,
  /\.md$/,
  /\.cases\.json$/,
  /\/testdata\//,
  /^functions\/eslint\.config\.mjs$/,
  /^functions\/vitest\.config\.ts$/,
];

class Ambiguous extends Error {}

const PACKAGE_JSON = 'functions/package.json';
const LOCKFILE = 'functions/pnpm-lock.yaml';
const RUNTIME_PACKAGES = new Set([
  'firebase-functions',
  'firebase-admin',
  '@google-cloud/functions-framework',
]);

const DEV_ONLY_SCRIPTS = new Set([
  'type-check',
  'lint',
  'lint:fix',
  'build:watch',
  'serve',
  'shell',
  'start',
  'deploy',
  'logs',
  'test',
]);
const devOnlyPackage = (name) =>
  name === 'vitest' || name === 'vite' || name.startsWith('@types/');

function packageJsonChanges() {
  const oldFile = process.env.AFFECTED_FUNCTIONS_OLD_PACKAGE;
  if (!oldFile || !existsSync(oldFile)) throw new Ambiguous(PACKAGE_JSON);
  const before = JSON.parse(read(oldFile));
  const after = JSON.parse(read(join(repoRoot, PACKAGE_JSON)));
  const IGNORED = new Set(['scripts', 'devDependencies', 'dependencies']);
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    if (IGNORED.has(key)) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      throw new Ambiguous(`${PACKAGE_JSON} changed "${key}"`);
  }
  const changedKeys = (a = {}, b = {}) =>
    [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
      (name) => a[name] !== b[name]
    );
  for (const script of changedKeys(before.scripts, after.scripts)) {
    if (!DEV_ONLY_SCRIPTS.has(script))
      throw new Ambiguous(`${PACKAGE_JSON} changed the ${script} script`);
  }
  for (const name of changedKeys(
    before.devDependencies,
    after.devDependencies
  )) {
    if (!devOnlyPackage(name))
      throw new Ambiguous(`${PACKAGE_JSON} changed devDependency ${name}`);
  }
  const oldDeps = before.dependencies ?? {};
  const newDeps = after.dependencies ?? {};
  return [
    ...new Set([...Object.keys(oldDeps), ...Object.keys(newDeps)]),
  ].filter((name) => oldDeps[name] !== newDeps[name]);
}

const unquote = (text) => text.trim().replace(/^'(.*)'$/, '$1');
const snapshotKey = (name, version) =>
  /^\d/.test(version) ? `${name}@${version}` : version;

function parseLock(text) {
  const lines = text
    .split(/^---\n/m)
    .at(-1)
    .split('\n');
  if (!/^lockfileVersion: '9\.\d+'$/.test(lines[0] ?? ''))
    throw new Ambiguous(`${LOCKFILE} is not lockfile v9`);
  const sections = new Map();
  let current = null;
  for (const line of lines) {
    const top = /^([A-Za-z]\w*):/.exec(line);
    if (top) {
      current = top[1];
      sections.set(current, []);
    } else if (current) sections.get(current).push(line);
  }
  const roots = new Map();
  let importer;
  let group = null;
  let name = null;
  for (const line of sections.get('importers') ?? []) {
    let m;
    if ((m = /^ {2}(\S.*):$/.exec(line))) {
      importer = unquote(m[1]);
      if (importer !== '.')
        throw new Ambiguous(`${LOCKFILE} has importer ${importer}`);
    } else if ((m = /^ {4}(\w+):$/.exec(line))) group = m[1];
    else if ((m = /^ {6}(\S.*):$/.exec(line))) name = unquote(m[1]);
    else if ((m = /^ {8}version: (.+)$/.exec(line))) {
      if (group === 'dependencies' || group === 'optionalDependencies')
        roots.set(name, snapshotKey(name, unquote(m[1])));
    }
  }
  const graph = new Map();
  let key = null;
  for (const line of sections.get('snapshots') ?? []) {
    let m;
    if ((m = /^ {2}(\S.*?):(?: \{\})?$/.exec(line))) {
      key = unquote(m[1]);
      graph.set(key, []);
    } else if ((m = /^ {4}(\w+):$/.exec(line))) group = m[1];
    else if ((m = /^ {6}(\S.*?): (.+)$/.exec(line))) {
      if (group === 'dependencies' || group === 'optionalDependencies')
        graph.get(key).push(snapshotKey(unquote(m[1]), unquote(m[2])));
    }
  }
  if (roots.size === 0 || graph.size === 0)
    throw new Ambiguous(`${LOCKFILE} could not be read`);
  const shared = ['settings', 'overrides', 'patchedDependencies']
    .map((section) => (sections.get(section) ?? []).join('\n'))
    .join('\n---\n');
  return { roots, graph, shared };
}

function runtimeClosure(lock, root) {
  const seen = new Set();
  const stack = [root];
  while (stack.length > 0) {
    const key = stack.pop();
    if (seen.has(key)) continue;
    seen.add(key);
    const children = lock.graph.get(key);
    if (!children)
      throw new Ambiguous(`${LOCKFILE} has no snapshot for ${key}`);
    stack.push(...children);
  }
  return seen;
}

function lockfileChanges() {
  const oldFile = process.env.AFFECTED_FUNCTIONS_OLD_LOCKFILE;
  if (!oldFile || !existsSync(oldFile)) throw new Ambiguous(LOCKFILE);
  const before = parseLock(read(oldFile));
  const after = parseLock(read(join(repoRoot, LOCKFILE)));
  if (before.shared !== after.shared)
    throw new Ambiguous(`${LOCKFILE} changed settings or overrides`);
  const names = new Set([...before.roots.keys(), ...after.roots.keys()]);
  const changed = [];
  for (const name of names) {
    const a = before.roots.get(name);
    const b = after.roots.get(name);
    if (a === undefined || b === undefined || a !== b) {
      changed.push(name);
      continue;
    }
    const x = runtimeClosure(before, a);
    const y = runtimeClosure(after, b);
    if (x.size !== y.size || [...x].some((k) => !y.has(k))) changed.push(name);
  }
  return changed;
}

function changedDependencies(relevant) {
  const names = new Set();
  if (relevant.includes(PACKAGE_JSON))
    packageJsonChanges().forEach((name) => names.add(name));
  if (relevant.includes(LOCKFILE))
    lockfileChanges().forEach((name) => names.add(name));
  for (const name of names) {
    if (RUNTIME_PACKAGES.has(name))
      throw new Ambiguous(`${PACKAGE_JSON} changed ${name}`);
  }
  return [...names].sort();
}

function packageImports(file) {
  const names = new Set();
  for (const { spec } of specifiers(read(file))) {
    if (spec.startsWith('.') || spec.startsWith('node:')) continue;
    const parts = spec.split('/');
    names.add(spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
  }
  return names;
}

const FEATURE_MISSING_DOC = 'functions/src/featureMissingDoc.ts';
const RUNTIME_FEATURE_ID_CALLERS = [
  'functions/src/aiGeneration.ts',
  'functions/src/featureGrant.ts',
  'functions/src/quizMediaArchive.ts',
];

function featureIdLists(source) {
  const lists = [
    /(ADMIN_PREVIEW_FEATURES[^=]*=\s*\[)([^\]]*)(\])/,
    /(PUBLIC_MISSING_DOC_FEATURES[^=]*=\s*\{)([^}]*)(\})/,
  ];
  const entries = [];
  let rest = source;
  for (const list of lists) {
    const match = list.exec(rest);
    if (!match) throw new Ambiguous(`${FEATURE_MISSING_DOC} lost an id list`);
    const body = match[2].replace(/\/\/.*$/gm, '');
    const items = body
      .split(',')
      .map((item) => item.replace(/\s+/g, ''))
      .filter(Boolean);
    entries.push(new Set(items));
    rest = rest.replace(list, '$1$3');
  }
  return { entries, rest };
}

function addedFeatureIds() {
  const oldFile = process.env.AFFECTED_FUNCTIONS_OLD_FEATURE_MISSING_DOC;
  if (!oldFile || !existsSync(oldFile)) return null;
  const before = featureIdLists(read(oldFile));
  const after = featureIdLists(read(join(repoRoot, FEATURE_MISSING_DOC)));
  if (before.rest !== after.rest) return null;
  const added = [];
  for (const [index, entries] of after.entries.entries()) {
    for (const entry of before.entries[index])
      if (!entries.has(entry)) return null;
    for (const entry of entries) {
      if (before.entries[index].has(entry)) continue;
      const id = /^(['"]?)([\w-]+)\1(:.*)?$/.exec(entry);
      if (!id) return null;
      added.push(id[2]);
    }
  }
  return added;
}

function reachesFeatureIds(files, ids) {
  if (ids.length === 0) return false;
  for (const file of files) {
    const path = toRepo(file);
    if (path === FEATURE_MISSING_DOC) continue;
    if (RUNTIME_FEATURE_ID_CALLERS.includes(path)) return true;
    if (
      /\b(?:ADMIN_PREVIEW_FEATURES|PUBLIC_MISSING_DOC_FEATURES)\b/.test(
        read(file)
      )
    )
      return true;
    const source = read(file);
    if (
      ids.some((id) =>
        ["'", '"', '`'].some((q) => source.includes(`${q}${id}${q}`))
      )
    )
      return true;
  }
  return false;
}

const read = (file) => readFileSync(file, 'utf-8');
const toRepo = (file) => relative(repoRoot, file).split('\\').join('/');

function typeOnly(statement) {
  if (/\/\/|\/\*|.\b(?:import|export)\b/s.test(statement)) return false;
  if (/^(?:import|export)\s+type\s+(?!from\b)/.test(statement)) return true;
  const clause = /^(?:import|export)\s*\{([^}]*)\}\s*from\b/.exec(statement);
  if (!clause) return false;
  const names = clause[1]
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  return (
    names.length > 0 &&
    names.every((name) => /^type\s+(?!as\b)[A-Za-z_$]/.test(name))
  );
}

function specifiers(source) {
  const found = [];
  const patterns = [
    [/\b(?:import|export)\s[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g, true],
    [/\bimport\s*['"]([^'"]+)['"]/g, true],
    [/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, true],
    [/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g, false],
  ];
  for (const [pattern, checked] of patterns) {
    for (const match of source.matchAll(pattern)) {
      if (!typeOnly(match[0])) found.push({ spec: match[1], checked });
    }
  }
  if (/\b(?:import|require)\(\s*[^'"\s)]/.test(source)) {
    throw new Ambiguous('computed import');
  }
  return found;
}

function dependencies(file) {
  const deps = [];
  for (const { spec, checked } of specifiers(read(file))) {
    if (!spec.startsWith('.')) continue;
    const target = tryResolve(file, spec);
    if (target) deps.push(target);
    else if (!checked)
      throw new Ambiguous(`unresolved require '${spec}' in ${toRepo(file)}`);
  }
  return deps;
}

function resolveRelative(fromFile, spec) {
  const target = tryResolve(fromFile, spec);
  if (!target)
    throw new Ambiguous(`unresolved import '${spec}' in ${toRepo(fromFile)}`);
  return target;
}

function tryResolve(fromFile, spec) {
  const base = resolve(dirname(fromFile), spec);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.json`,
    join(base, 'index.ts'),
    base.replace(/\.js$/, '.ts'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

const closures = new Map();
function closure(entry) {
  const seen = new Set();
  const stack = [entry];
  while (stack.length > 0) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (file.endsWith('.ts')) stack.push(...dependencies(file));
  }
  return seen;
}

function barrelExports(raw = read(indexFile)) {
  const source = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const statements = source
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  const exports = new Map();
  for (const statement of statements) {
    const match = /^export\s*\{([^}]*)\}\s*from\s*['"](\.[^'"]+)['"]$/.exec(
      statement
    );
    if (!match)
      throw new Ambiguous(
        `index.ts has a statement other than a re-export: ${statement.slice(0, 80)}`
      );
    const module = resolveRelative(indexFile, match[2]);
    for (const part of match[1]
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)) {
      const name = part
        .split(/\s+as\s+/)
        .pop()
        .trim();
      if (!/^[A-Za-z_$][\w$]*$/.test(name))
        throw new Ambiguous(`odd export '${part}'`);
      exports.set(name, { module, local: part.split(/\s+as\s+/)[0].trim() });
    }
  }
  if (exports.size === 0) throw new Ambiguous('no exports found in index.ts');
  return exports;
}

function changedBarrelExports(exports) {
  const oldIndex = process.env.AFFECTED_FUNCTIONS_OLD_INDEX;
  if (!oldIndex || !existsSync(oldIndex))
    throw new Ambiguous('functions/src/index.ts');
  const before = barrelExports(read(oldIndex));
  for (const name of before.keys()) {
    if (!exports.has(name)) throw new Ambiguous(`index.ts removed ${name}`);
  }
  const key = (entry) => `${entry.module}#${entry.local}`;
  return [...exports]
    .filter(
      ([name, entry]) =>
        !before.has(name) || key(before.get(name)) !== key(entry)
    )
    .map(([name]) => name);
}

function affected(changed) {
  let relevant = changed.filter(
    (path) =>
      path.startsWith('functions/') &&
      !NO_RUNTIME_EFFECT.some((re) => re.test(path))
  );
  let deps = [];
  if (relevant.includes(PACKAGE_JSON) || relevant.includes(LOCKFILE)) {
    deps = changedDependencies(relevant);
    relevant = relevant.filter(
      (path) => path !== PACKAGE_JSON && path !== LOCKFILE
    );
  }
  if (relevant.length === 0 && deps.length === 0) return [];

  const changedSources = new Set();
  for (const path of relevant) {
    const file = join(repoRoot, path);
    if (!path.startsWith('functions/src/') || !existsSync(file))
      throw new Ambiguous(path);
    if (path === 'functions/src/index.ts') continue;
    if (path === 'functions/src/functionsInit.ts') throw new Ambiguous(path);
    if (/setGlobalOptions\s*\(/.test(read(file)))
      throw new Ambiguous(`${path} sets global options`);
    changedSources.add(file);
  }

  const exports = barrelExports();
  const names = relevant.includes('functions/src/index.ts')
    ? changedBarrelExports(exports)
    : [];
  const featureFile = join(repoRoot, FEATURE_MISSING_DOC);
  const addedIds = changedSources.has(featureFile) ? addedFeatureIds() : null;
  const unattributed = new Set(changedSources);
  const unimported = new Set(deps);
  const imports = new Map();
  for (const [name, { module }] of exports) {
    if (names.includes(name) && deps.length === 0) continue;
    if (!closures.has(module)) closures.set(module, closure(module));
    const files = closures.get(module);
    const hits = [...changedSources].filter((file) => files.has(file));
    hits.forEach((file) => unattributed.delete(file));
    const real = hits.filter(
      (file) =>
        file !== featureFile ||
        addedIds === null ||
        reachesFeatureIds(files, addedIds)
    );
    let usesDep = false;
    for (const file of deps.length > 0 ? files : []) {
      if (!file.endsWith('.ts')) continue;
      if (!imports.has(file)) imports.set(file, packageImports(file));
      for (const dep of deps) {
        if (imports.get(file).has(dep)) {
          usesDep = true;
          unimported.delete(dep);
        }
      }
    }
    if ((real.length > 0 || usesDep) && !names.includes(name)) names.push(name);
  }
  if (unimported.size > 0)
    throw new Ambiguous(
      `${PACKAGE_JSON} changed ${[...unimported].join(', ')}, which no function imports by name`
    );
  for (const file of unattributed) {
    if (!file.endsWith('.ts'))
      throw new Ambiguous(
        `${toRepo(file)} is not imported but may be read at runtime`
      );
  }
  if (names.length > exports.size * MAX_NAMED_SHARE)
    throw new Ambiguous(`${names.length} of ${exports.size} exports affected`);
  return names.sort();
}

/** The most functions one changed file may reach and still deploy right away. */
const SHARED_FILE_REACH = 20;

/** Every quoted name in the changed screens, so a function they call never waits. */
function namesCalledByScreens(changed, exports) {
  const sources = changed
    .filter(
      (path) =>
        /\.tsx?$/.test(path) &&
        !/^(functions|tests|scripts|extension)\//.test(path) &&
        !/\.(test|spec)\.tsx?$/.test(path) &&
        existsSync(join(repoRoot, path))
    )
    .map((path) => read(join(repoRoot, path)));
  return [...exports.keys()].filter((name) =>
    sources.some((source) =>
      ["'", '"', '`'].some((q) => source.includes(`${q}${name}${q}`))
    )
  );
}

function newExports(exports) {
  const before = barrelExports(read(process.env.AFFECTED_FUNCTIONS_OLD_INDEX));
  return [...exports]
    .filter(([name, entry]) => {
      const old = before.get(name);
      return !old || old.module !== entry.module || old.local !== entry.local;
    })
    .map(([name]) => name);
}

/** Splits what a push affects into functions to deploy now and functions that only a widely shared file reaches. */
function split(changed) {
  const exports = barrelExports();
  let all;
  try {
    all = affected(changed);
  } catch (error) {
    if (!(error instanceof Ambiguous)) throw error;
    process.stderr.write(`Every function is affected: ${error.message}\n`);
    all = 'ALL';
  }
  if (all.length === 0) return { now: [], wait: [] };
  for (const { module } of exports.values())
    if (!closures.has(module)) closures.set(module, closure(module));
  const now = new Set(
    changed.includes('functions/src/index.ts') ? newExports(exports) : []
  );
  for (const path of changed) {
    const file = join(repoRoot, path);
    if (
      !path.startsWith('functions/src/') ||
      path === 'functions/src/index.ts' ||
      NO_RUNTIME_EFFECT.some((re) => re.test(path)) ||
      !existsSync(file)
    )
      continue;
    const reached = [...exports].filter(([, { module }]) =>
      closures.get(module).has(file)
    );
    const soon =
      reached.length <= SHARED_FILE_REACH
        ? reached
        : reached.filter(([, { module }]) => module === file);
    soon.forEach(([name]) => now.add(name));
  }
  const hit = (name) => all === 'ALL' || all.includes(name);
  namesCalledByScreens(changed, exports)
    .filter(hit)
    .forEach((name) => now.add(name));
  if (all !== 'ALL' && all.length <= SHARED_FILE_REACH)
    all.forEach((name) => now.add(name));
  return {
    now: [...now].filter(hit).sort(),
    wait: all === 'ALL' ? 'ALL' : all.filter((name) => !now.has(name)),
  };
}

if (process.argv[3] === '--edges') {
  const edges = {};
  for (const path of process.argv.slice(4)) {
    const file = join(repoRoot, path);
    edges[path] = dependencies(file).map(toRepo);
  }
  process.stdout.write(JSON.stringify(edges));
  process.exit(0);
}

const changed = read(0)
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean);
if (process.argv[3] === '--split') {
  process.stdout.write(`${JSON.stringify(split(changed))}\n`);
  process.exit(0);
}
try {
  process.stdout.write(`${affected(changed).join(',')}\n`);
} catch (error) {
  if (!(error instanceof Ambiguous)) throw error;
  process.stderr.write(`Deploying every function: ${error.message}\n`);
  process.stdout.write('ALL\n');
}
