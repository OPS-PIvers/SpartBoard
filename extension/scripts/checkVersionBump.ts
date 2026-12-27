import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { changedFiles, readDist, versionRose } from './versionBump.ts';

const extDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const repoRoot = path.dirname(extDir);
const MANIFEST_PATH = 'extension/manifest.json';
const INSTALL_INPUTS = [
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'patches',
  'extension/pnpm-lock.yaml',
];

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' });

const versionAt = (revision: string) =>
  (
    JSON.parse(git('show', `${revision}:${MANIFEST_PATH}`)) as {
      version: string;
    }
  ).version;

const run = (cwd: string, command: string, ...args: string[]) =>
  execFileSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, HUSKY: '0' },
  });

function prepareDependencies(baseRoot: string) {
  const unchanged =
    spawnSync(
      'git',
      ['diff', '--quiet', 'HEAD^1', 'HEAD', '--', ...INSTALL_INPUTS],
      { cwd: repoRoot }
    ).status === 0;
  if (unchanged) {
    symlinkSync(
      path.join(repoRoot, 'node_modules'),
      path.join(baseRoot, 'node_modules')
    );
    return;
  }
  run(baseRoot, 'pnpm', 'install', '--frozen-lockfile');
  run(baseRoot, 'pnpm', '-C', 'extension', 'install', '--frozen-lockfile');
}

function changesFromBase() {
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'spart-extension-base-'));
  const baseRoot = path.join(scratch, 'repo');
  try {
    git('worktree', 'add', '--detach', baseRoot, 'HEAD^1');
    prepareDependencies(baseRoot);
    run(path.join(baseRoot, 'extension'), 'node', 'scripts/build.ts', '--prod');
    return changedFiles(
      readDist(path.join(baseRoot, 'extension/dist/prod')),
      readDist(path.join(extDir, 'dist/prod'))
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    git('worktree', 'prune');
  }
}

const version = versionAt('HEAD');
if (versionRose(versionAt('HEAD^1'), version)) {
  console.log(`Extension version raised to ${version}.`);
} else {
  const started = Date.now();
  const files = changesFromBase();
  console.log(
    `Built the base extension in ${Math.round((Date.now() - started) / 1000)}s.`
  );
  if (files.length) {
    console.error(
      `::error::This PR changes what the Chrome extension ships but does not raise "version" in ${MANIFEST_PATH} (still ${version}). The Web Store only publishes a higher version, so bump it (and extension/package.json to match).`
    );
    console.error(`Changed in dist/prod:\n  ${files.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`The prod build matches the base (${version}).`);
}
