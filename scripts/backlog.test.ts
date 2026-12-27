import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addedFiles, check, nextId, openPrFiles, render } from './backlog.mjs';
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
    expect(check(repoRoot, new Set()).errors).toEqual([]);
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

  it('skips a number held by an open PR', () => {
    const calls: string[] = [];
    const gh = (args: string[]) => {
      calls.push(args[2]);
      if (args[2].includes('pulls?state=open')) return '41\n42\n';
      return args[2].includes('pulls/41/')
        ? 'components/x.tsx\nbacklog/agent/10-ready/AB-600-held.md\n'
        : 'backlog/paul/10-now/PT-700-held.md\n';
    };
    const files = openPrFiles(root, gh) ?? [];
    expect(calls).toHaveLength(3);
    expect(nextId(root, 'AB', false, files)).toBe('AB-601');
    expect(nextId(root, 'PT', false, files)).toBe('PT-701');
  });

  it('falls back to the checkout when GitHub cannot be read', () => {
    const files = openPrFiles(root, () => {
      throw new Error('offline');
    });
    expect(files).toBeNull();
    expect(nextId(root, 'AB', false, files ?? [])).toBe('AB-483');
  });

  const other = 'backlog/agent/10-ready/AB-7-other.md';

  it('fails a duplicate ID the PR added', () => {
    put(other, '- **AB-7 Other** (S).\n');
    expect(check(root).errors[0]).toContain('AB-7 is used by');
    const added = addedFiles([{ status: 'added', filename: other }]);
    expect(check(root, added).errors[0]).toContain('AB-7 is used by');
    const renumbered = addedFiles([
      {
        status: 'renamed',
        filename: other,
        previous_filename: 'backlog/agent/10-ready/AB-8-other.md',
      },
    ]);
    expect(check(root, renumbered).errors).toHaveLength(1);
  });

  it('fails a duplicate added alongside a move of the same ID', () => {
    const moved = 'backlog/agent/10-ready/AB-7-seven.md';
    put(other, '- **AB-7 Other** (S).\n');
    const added = addedFiles([
      {
        status: 'renamed',
        filename: moved,
        previous_filename: 'backlog/agent/20-blocked/AB-7-seven.md',
      },
      { status: 'added', filename: other },
    ]);
    expect(check(root, added).errors).toHaveLength(1);
  });

  it('counts a copied item as added', () => {
    put(other, '- **AB-7 Other** (S).\n');
    const added = addedFiles([
      {
        status: 'copied',
        filename: other,
        previous_filename: 'backlog/agent/10-ready/AB-7-seven.md',
      },
    ]);
    expect(check(root, added).errors).toHaveLength(1);
  });

  it('keeps the other PRs when one cannot be read', () => {
    const gh = (args: string[]) => {
      if (args[2].includes('pulls?state=open')) return '41\n42\n';
      if (args[2].includes('pulls/41/')) throw new Error('gone');
      return 'backlog/agent/10-ready/AB-600-held.md\n';
    };
    expect(nextId(root, 'AB', false, openPrFiles(root, gh) ?? [])).toBe(
      'AB-601'
    );
  });

  it('only warns about a duplicate ID the PR inherited', () => {
    put(other, '- **AB-7 Other** (S).\n');
    const from = 'backlog/agent/20-blocked/AB-7-other.md';
    for (const files of [
      [{ status: 'modified', filename: other }],
      [{ status: 'added', filename: 'components/x.tsx' }],
      [{ status: 'renamed', filename: other, previous_filename: from }],
      [
        { status: 'removed', filename: from },
        { status: 'added', filename: other },
      ],
    ]) {
      const result = check(root, addedFiles(files));
      expect(result.errors).toEqual([]);
      expect(result.warnings[0]).toContain('AB-7 is used by');
    }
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
