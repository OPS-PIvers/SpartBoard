#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const KINDS = {
  agent: { prefix: 'AB', root: 'AGENT_BACKLOG.md', floor: 483 },
  paul: { prefix: 'PT', root: 'PAUL_TODO.md', floor: 420 },
};
const SECTION = '_section.md';
const ITEM_ID = /^(?:- (?:\[[ x]\] )?\*\*|\| )((?:AB|PT)-\d+)\b/;
const FILE_ID = /^((?:AB|PT)-(\d+))-[a-z0-9-]+\.md$/;

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const relTo = (/** @type {string} */ root, /** @type {string} */ p) =>
  path.relative(root, p).split(path.sep).join('/');

/** @param {string} root @param {'agent'|'paul'} kind */
export function readSections(root, kind) {
  const dir = path.join(root, 'backlog', kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => statSync(path.join(dir, name)).isDirectory())
    .sort()
    .map((name) => {
      const sectionDir = path.join(dir, name);
      const files = readdirSync(sectionDir).filter((f) => f !== SECTION);
      const items = files.map((file) => {
        const full = path.join(sectionDir, file);
        const text = readFileSync(full, 'utf-8')
          .replace(/\r\n/g, '\n')
          .trimEnd();
        const fileId = FILE_ID.exec(file);
        return {
          file: full,
          name: file,
          text,
          id: ITEM_ID.exec(text)?.[1] ?? null,
          fileId: fileId?.[1] ?? null,
          num: fileId ? Number(fileId[2]) : null,
        };
      });
      items.sort((a, b) =>
        a.num !== null && b.num !== null
          ? b.num - a.num
          : a.num !== null
            ? -1
            : b.num !== null
              ? 1
              : a.name.localeCompare(b.name)
      );
      const sectionFile = path.join(sectionDir, SECTION);
      const head = existsSync(sectionFile)
        ? readFileSync(sectionFile, 'utf-8').replace(/\r\n/g, '\n').trimEnd()
        : null;
      return { dir: sectionDir, name, head, items };
    });
}

/** The whole list on one page: the root file's instructions, then every section. */
export function render(
  /** @type {string} */ root,
  /** @type {'agent'|'paul'} */ kind
) {
  const parts = [
    readFileSync(path.join(root, KINDS[kind].root), 'utf-8').trimEnd(),
  ];
  for (const section of readSections(root, kind)) {
    const head = section.head ?? '';
    const lastLine = head.split('\n').at(-1) ?? '';
    const table = /^\|\s*-/.test(lastLine);
    const body = section.items.map((i) => i.text).join(table ? '\n' : '\n\n');
    parts.push(
      table ? `${head}\n${body}` : [head, body].filter(Boolean).join('\n\n')
    );
  }
  return `${parts.join('\n\n')}\n`;
}

/** IDs ever added under backlog/, so a deleted item's ID is never handed out again. */
function idsInHistory(
  /** @type {string} */ root,
  /** @type {string} */ prefix
) {
  try {
    const out = execFileSync(
      'git',
      [
        'log',
        '--all',
        '--diff-filter=A',
        '--name-only',
        '--format=',
        '--',
        'backlog/',
      ],
      { cwd: root, encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 }
    );
    return idNumbers(
      prefix,
      out.split('\n').map((line) => line.trim())
    );
  } catch {
    return [];
  }
}

/** @param {string[]} args @param {string} cwd */
function runGh(args, cwd) {
  return execFileSync('gh', args, {
    cwd,
    encoding: 'utf-8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 20000,
  });
}

/** Backlog file paths in open PRs, or null when GitHub can't be read. */
export function openPrFiles(
  /** @type {string} */ root,
  /** @type {(args: string[], cwd: string) => string} */ gh = runGh
) {
  const list = (/** @type {string} */ endpoint, /** @type {string} */ jq) =>
    gh(
      ['api', '--paginate', `repos/{owner}/{repo}/${endpoint}`, '--jq', jq],
      root
    )
      .split('\n')
      .filter(Boolean);
  let numbers;
  try {
    numbers = list('pulls?state=open&per_page=100', '.[].number');
  } catch {
    return null;
  }
  return numbers.flatMap((n) => {
    try {
      return list(
        `pulls/${n}/files?per_page=100`,
        '.[].filename | select(startswith("backlog/"))'
      );
    } catch {
      console.error(
        `warning: could not read the files of PR #${n}, so it may already hold this number.`
      );
      return [];
    }
  });
}

/** @param {string} prefix @param {string[]} files */
function idNumbers(prefix, files) {
  return files
    .filter((file) => file.startsWith('backlog/'))
    .map((file) => FILE_ID.exec(path.posix.basename(file)))
    .filter((m) => m && m[1].startsWith(`${prefix}-`))
    .map((m) => Number(/** @type {RegExpExecArray} */ (m)[2]));
}

/** @typedef {{ status: string, filename: string, previous_filename?: string }} PrFile */

/** Backlog files of each ID the PR holds more often than before. A move between folders nets to zero. */
export function addedFiles(/** @type {PrFile[]} */ files) {
  /** @type {Map<string, number>} */ const net = new Map();
  /** @type {Map<string, string[]>} */ const incoming = new Map();
  const idOf = (/** @type {string} */ file) =>
    file.startsWith('backlog/')
      ? FILE_ID.exec(path.posix.basename(file))?.[1]
      : undefined;
  const count = (/** @type {string} */ file, /** @type {number} */ step) => {
    const id = idOf(file);
    if (id) net.set(id, (net.get(id) ?? 0) + step);
    return id;
  };
  for (const { status, filename, previous_filename } of files) {
    if (status === 'removed') count(filename, -1);
    if (status === 'renamed' && previous_filename) count(previous_filename, -1);
    if (!['added', 'renamed', 'copied'].includes(status)) continue;
    const id = count(filename, 1);
    if (id) incoming.set(id, [...(incoming.get(id) ?? []), filename]);
  }
  return new Set(
    [...incoming].flatMap(([id, names]) =>
      (net.get(id) ?? 0) > 0 ? names : []
    )
  );
}

export function nextId(
  /** @type {string} */ root,
  /** @type {'AB'|'PT'} */ prefix,
  history = true,
  /** @type {string[]} */ prFiles = []
) {
  const kind = prefix === 'AB' ? 'agent' : 'paul';
  const nums = readSections(root, kind).flatMap((s) =>
    s.items.map((i) => i.num ?? 0)
  );
  if (history) nums.push(...idsInHistory(root, prefix));
  nums.push(...idNumbers(prefix, prFiles));
  return `${prefix}-${Math.max(KINDS[kind].floor, ...nums.map((n) => n + 1))}`;
}

/** @returns {{ errors: string[], warnings: string[] }} */
export function check(
  /** @type {string} */ root,
  /** @type {Set<string> | null} */ added = null
) {
  /** @type {string[]} */ const errors = [];
  /** @type {string[]} */ const warnings = [];
  /** @type {Map<string, string[]>} */ const seen = new Map();
  for (const kind of /** @type {const} */ (['agent', 'paul'])) {
    const { prefix, root: rootFile } = KINDS[kind];
    const rootText = readFileSync(path.join(root, rootFile), 'utf-8');
    for (const line of rootText.split('\n')) {
      const m = ITEM_ID.exec(line);
      if (m)
        errors.push(
          `${rootFile} holds ${m[1]}: put each item in its own file under backlog/${kind}/ (see the top of ${rootFile}).`
        );
    }
    const dir = path.join(root, 'backlog', kind);
    if (!existsSync(dir)) {
      errors.push(`backlog/${kind}/ is missing.`);
      continue;
    }
    for (const name of readdirSync(dir)) {
      if (!statSync(path.join(dir, name)).isDirectory())
        errors.push(
          `backlog/${kind}/${name}: items go in a section folder, not at the top.`
        );
    }
    for (const section of readSections(root, kind)) {
      if (section.head === null)
        errors.push(`${relTo(root, section.dir)} has no ${SECTION}.`);
      for (const item of section.items) {
        const where = relTo(root, item.file);
        if (!item.name.endsWith('.md'))
          errors.push(`${where}: items are .md files.`);
        if (item.id && !item.id.startsWith(`${prefix}-`))
          errors.push(
            `${where}: ${item.id} belongs under backlog/${item.id.startsWith('AB-') ? 'agent' : 'paul'}/.`
          );
        if (item.id && item.fileId !== item.id)
          errors.push(
            `${where}: the file name must start with ${item.id}-, the ID in its first line.`
          );
        if (item.fileId && item.id !== item.fileId)
          errors.push(
            `${where}: the first line must start with the item's ID, ${item.fileId}.`
          );
        if (item.id) seen.set(item.id, [...(seen.get(item.id) ?? []), where]);
      }
    }
  }
  for (const [id, files] of seen) {
    if (files.length < 2) continue;
    const message = `${id} is used by ${files.join(' and ')}. Give the newer item \`pnpm backlog next ${id.slice(0, 2)}\` and rename its file.`;
    if (!added || files.some((f) => added.has(f))) errors.push(message);
    else warnings.push(message);
  }
  return { errors, warnings };
}

function main(/** @type {string[]} */ argv) {
  const [command, ...rest] = argv;
  const flag = (/** @type {string} */ name) => {
    const i = rest.indexOf(name);
    return i === -1 ? null : rest[i + 1];
  };
  if (command === 'print') {
    const kinds =
      rest[0] === 'agent' || rest[0] === 'paul' ? [rest[0]] : ['agent', 'paul'];
    const text = kinds
      .map((k) => render(repoRoot, /** @type {'agent'|'paul'} */ (k)))
      .join('\n---\n\n');
    const out = flag('--out');
    if (out) writeFileSync(out, text);
    else process.stdout.write(text);
    return 0;
  }
  if (command === 'next') {
    const prefix = (rest[0] ?? '').toUpperCase();
    if (prefix !== 'AB' && prefix !== 'PT') {
      console.error('Usage: pnpm backlog next AB|PT');
      return 1;
    }
    const prFiles = openPrFiles(repoRoot);
    if (!prFiles)
      console.error(
        'warning: could not read open PRs, so another PR may already hold this number.'
      );
    console.log(nextId(repoRoot, prefix, true, prFiles ?? []));
    return 0;
  }
  if (command === 'check') {
    const prFile = flag('--pr-files');
    const added =
      prFile && existsSync(prFile)
        ? addedFiles(JSON.parse(readFileSync(prFile, 'utf-8')))
        : null;
    const { errors, warnings } = check(repoRoot, added);
    for (const w of warnings)
      console.log(
        process.env.GITHUB_ACTIONS ? `::warning::${w}` : `warning: ${w}`
      );
    for (const e of errors)
      console.error(
        process.env.GITHUB_ACTIONS ? `::error::${e}` : `error: ${e}`
      );
    if (!errors.length) console.log('Backlog OK.');
    return errors.length ? 1 : 0;
  }
  if (command === 'stats') {
    for (const kind of /** @type {const} */ (['agent', 'paul'])) {
      const sections = readSections(repoRoot, kind);
      const total = sections.reduce(
        (n, s) => n + s.items.filter((i) => i.id).length,
        0
      );
      console.log(`${kind}: ${total} items`);
      for (const s of sections) console.log(`  ${s.name}: ${s.items.length}`);
    }
    return 0;
  }
  console.error(
    'Usage: pnpm backlog print [agent|paul] [--out FILE] | next AB|PT | check [--pr-files FILE] | stats'
  );
  return 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = main(process.argv.slice(2));
}
