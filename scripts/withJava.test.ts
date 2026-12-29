import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { forShell, javaEnv, javaMajor } from './withJava.mjs';

describe('withJava', () => {
  it('keeps a quoted script in one piece on Windows', () => {
    expect(forShell('node scripts/runRulesTests.mjs', 'win32')).toBe(
      '"node scripts/runRulesTests.mjs"'
    );
    expect(forShell('--only', 'win32')).toBe('--only');
    expect(forShell('node a.mjs', 'linux')).toBe('node a.mjs');
  });

  it('reads the major version past other lines', () => {
    expect(
      javaMajor(
        'Picked up JAVA_TOOL_OPTIONS: -Dx=1\nopenjdk version "21.0.13.1" 2026-11-17'
      )
    ).toBe(21);
    expect(javaMajor('java version "1.8.0_402"')).toBe(8);
    expect(javaMajor(undefined)).toBe(0);
  });

  it('switches to the downloaded JDK only when Java is too old and the JDK is there', () => {
    const jdk = mkdtempSync(join(tmpdir(), 'jdk-'));
    const env = { PATH: 'before' };
    try {
      expect(javaEnv(env, 21, jdk)).toBe(env);
      mkdirSync(join(jdk, 'bin'));
      writeFileSync(join(jdk, 'bin/java'), '');
      expect(javaEnv(env, 25, jdk)).toBe(env);
      expect(javaEnv(env, 21, jdk)).toEqual({
        JAVA_HOME: jdk,
        PATH: `${join(jdk, 'bin')}${delimiter}before`,
      });
    } finally {
      rmSync(jdk, { recursive: true, force: true });
    }
  });
});
