import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { BundleSource } from './bundleSources.ts';
import { changesNeedingBump, MANIFEST_PATH } from './versionBump.ts';

const extDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: path.dirname(extDir),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

const readAt = (revision: string) => (file: string) => {
  try {
    return git('show', `${revision}:${file}`);
  } catch {
    return null;
  }
};

const { version, files } = changesNeedingBump({
  changed: git('diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD')
    .split('\0')
    .filter(Boolean),
  sources: JSON.parse(
    readFileSync(path.join(extDir, 'dist/prod-sources.json'), 'utf8')
  ) as BundleSource[],
  readBase: readAt('HEAD^1'),
  readHead: readAt('HEAD'),
});

if (files.length) {
  console.error(
    `::error::This PR changes what the Chrome extension ships but does not raise "version" in ${MANIFEST_PATH} (still ${version}). The Web Store only publishes a higher version, so bump it (and extension/package.json to match).`
  );
  for (const file of files) console.error(`  ${file}`);
  process.exit(1);
}
console.log(`Extension version check passed (${version}).`);
