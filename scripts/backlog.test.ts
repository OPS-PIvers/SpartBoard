import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { check, nextId, render } from './backlog.mjs';
import { planChecks } from './checkChanged.mjs';

const repoRoot = path.resolve(__dirname, '..');
let root = '';

function put(file: string, text: string) {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'backlog-'));
  put('AGENT_BACKLOG.md', '# Agent backlog\n');
  put('PAUL_TODO.md', "# Paul's to-do\n");
  put('backlog/agent/10-ready/_section.md', '## Ready\n');
  put('backlog/agent/10-ready/AB-7-seven.md', '- **AB-7 Seven** (S). Brief.\n');
  put(
    'backlog/agent/10-ready/AB-12-twelve.md',
    '- **AB-12 Twelve** (M). Brief.\n'
  );
  put(
    'backlog/paul/23-flags/_section.md',
    '### Flags\n\n| ID | Flag |\n| --- | --- |\n'
  );
  put('backlog/paul/23-flags/PT-3-a.md', '| PT-3 | A |\n');
  put('backlog/paul/23-flags/PT-500-b.md', '| PT-500 | B |\n');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('backlog', () => {
  it('the repo backlog passes its own check', () => {
    expect(check(repoRoot)).toEqual({ errors: [], warnings: [] });
  });

  it('renders the newest item first and keeps table rows together', () => {
    expect(render(root, 'agent')).toBe(
      '# Agent backlog\n\n## Ready\n\n- **AB-12 Twelve** (M). Brief.\n\n- **AB-7 Seven** (S). Brief.\n'
    );
    expect(render(root, 'paul')).toContain(
      '| --- | --- |\n| PT-500 | B |\n| PT-3 | A |\n'
    );
  });

  it('hands out the next ID above the floor and every existing item', () => {
    expect(nextId(root, 'AB', false)).toBe('AB-483');
    expect(nextId(root, 'PT', false)).toBe('PT-501');
  });

  it('refuses an item written into a root file', () => {
    put('PAUL_TODO.md', "# Paul's to-do\n\n- [ ] **PT-9 You: do it**\n");
    expect(check(root).errors).toEqual([
      expect.stringContaining('PAUL_TODO.md holds PT-9'),
    ]);
  });

  it('refuses a file whose name and first line disagree', () => {
    put('backlog/agent/10-ready/AB-8-eight.md', '- **AB-9 Nine** (S).\n');
    expect(check(root).errors).toHaveLength(2);
  });

  it('fails a duplicate ID only for a PR that touches one of its files', () => {
    put('backlog/agent/10-ready/AB-7-other.md', '- **AB-7 Other** (S).\n');
    expect(check(root).errors[0]).toContain('AB-7 is used by');
    const unrelated = check(root, new Set(['components/x.tsx']));
    expect(unrelated.errors).toEqual([]);
    expect(unrelated.warnings[0]).toContain('AB-7 is used by');
    expect(
      check(root, new Set(['backlog/agent/10-ready/AB-7-other.md'])).errors
    ).toHaveLength(1);
  });

  it('runs from check:changed when a backlog file changes', () => {
    const names = (files: string[], deleted: string[] = []) =>
      planChecks(files, { lint: false, deleted }).map((s) => s.name);
    expect(names(['backlog/agent/10-ready/AB-7-seven.md'])).toContain(
      'backlog'
    );
    expect(names(['AGENT_BACKLOG.md'])).toContain('backlog');
    expect(names([], ['backlog/paul/10-now/PT-2-x.md'])).toContain('backlog');
    expect(names(['docs/a.md'])).not.toContain('backlog');
  });
});
