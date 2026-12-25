import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = resolve(__dirname, 'lti-keygen.mjs');
let root = '';
const jwks = () => join(root, 'functions/src/lti/toolJwks.ts');
const run = (...args: string[]) =>
  spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    env: { ...process.env, TMPDIR: root },
    encoding: 'utf8',
  });
const kids = () =>
  [...readFileSync(jwks(), 'utf8').matchAll(/["']?kid["']?: ?["']([^"']+)/g)]
    .map((m) => m[1])
    .filter((k) => k !== 'string');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'lti-keygen-'));
  mkdirSync(join(root, 'functions/src/lti'), { recursive: true });
  writeFileSync(
    jwks(),
    readFileSync(resolve(__dirname, '../functions/src/lti/toolJwks.ts'), 'utf8')
  );
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('lti-keygen rotation', () => {
  it('keeps the published keys and signs with the new one', () => {
    expect(run('next-kid').status).toBe(0);
    expect(kids()).toEqual(['next-kid', 'spartboard-lti-2026-06']);
    expect(run('third-kid').status).toBe(0);
    expect(kids()).toEqual(['third-kid', 'next-kid', 'spartboard-lti-2026-06']);
    const out = readFileSync(jwks(), 'utf8');
    expect(out).toContain("TOOL_SIGNING_KID = 'third-kid'");
    expect(out).not.toMatch(/^\s*\/[/*]/m);
  });

  it('refuses a kid that is already published', () => {
    const before = readFileSync(jwks(), 'utf8');
    const res = run();
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('already published');
    expect(readFileSync(jwks(), 'utf8')).toBe(before);
  });
});
