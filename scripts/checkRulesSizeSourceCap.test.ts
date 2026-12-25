import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const root = mkdtempSync(join(tmpdir(), 'rules-cap-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('checkRulesSize over the source cap', () => {
  it('does not tell the developer to shorten comments, which are not counted', () => {
    mkdirSync(join(root, 'scripts/rulesAst'), { recursive: true });
    for (const file of [
      'checkRulesSize.mjs',
      'minifyRules.mjs',
      'rulesSizeBudget.mjs',
      'stripRulesComments.mjs',
      'rulesAst/emulatorJar.mjs',
    ])
      cpSync(resolve(__dirname, file), join(root, 'scripts', file));
    writeFileSync(
      join(root, 'firestore.rules'),
      `// a comment\n${'allow read: if true;\n'.repeat(14000)}`
    );
    const res = spawnSync(
      process.execPath,
      [join(root, 'scripts/checkRulesSize.mjs')],
      { encoding: 'utf8' }
    );
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('OVER the 262144-byte');
    expect(res.stderr).not.toMatch(/condense comment|count toward/i);
    expect(res.stderr).toContain('Comments and blank lines are not counted');
  });
});
