import { describe, it, expect, afterEach } from 'vitest';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { resolve, dirname, join, delimiter } from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const scriptPath = resolve(
  __dirname,
  '../.github/scripts/wait-for-firestore-indexes.sh'
);

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

function run(fieldStatesByPoll: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'wait-indexes-'));
  dirs.push(dir);
  fieldStatesByPoll.forEach((lines, i) =>
    writeFileSync(join(dir, `fields-${i}`), lines)
  );
  writeFileSync(join(dir, 'polls'), '0');
  writeFileSync(
    join(dir, 'gcloud'),
    `#!/usr/bin/env bash
case "$*" in
  *"composite list"*) echo READY ;;
  *"fields list"*"value("*)
    n=$(cat "${dir}/polls")
    echo $((n + 1)) > "${dir}/polls"
    cat "${dir}/fields-$n" 2>/dev/null || cat "${dir}/fields-${fieldStatesByPoll.length - 1}" ;;
esac
`
  );
  chmodSync(join(dir, 'gcloud'), 0o755);
  writeFileSync(join(dir, 'sa.json'), '{}');
  const result = spawnSync('bash', [scriptPath, 'demo-project'], {
    encoding: 'utf-8',
    env: {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env.PATH}`,
      GOOGLE_APPLICATION_CREDENTIALS: join(dir, 'sa.json'),
      WAIT_INDEXES_TIMEOUT: '3',
      WAIT_INDEXES_POLL_INTERVAL: '0.05',
    },
  });
  return {
    ...result,
    polls: Number(readFileSync(join(dir, 'polls'), 'utf-8')),
  };
}

describe('wait-for-firestore-indexes.sh single-field indexes', () => {
  it('waits for a single-field index that is still building', () => {
    const result = run(['READY;CREATING\n\nREADY\n', 'READY;READY\n\nREADY\n']);
    expect(result.status).toBe(0);
    expect(result.polls).toBe(2);
    expect(result.stdout).toContain('All 4 indexes are READY.');
  });

  it('fails on a single-field index that needs repair', () => {
    const result = run(['READY;NEEDS_REPAIR\n']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('NEEDS_REPAIR');
  });

  it('times out while a single-field index never finishes', () => {
    const result = run(['CREATING\n']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('timed out');
  });
});
