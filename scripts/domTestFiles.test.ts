import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { domTestFiles, usesTheDom } from './domTestFiles.ts';

describe('usesTheDom', () => {
  it.each([
    "import { renderHook } from '@testing-library/react';",
    'document.body.innerHTML = "";',
    'window.localStorage.clear();',
    '// @vitest-environment jsdom',
  ])('sends %s to jsdom', (source) => {
    expect(usesTheDom(source)).toBe(true);
  });

  it('keeps a plain logic test in Node', () => {
    expect(
      usesTheDom("import { sum } from './sum';\nexpect(sum(1, 2)).toBe(3);")
    ).toBe(false);
  });
});

describe('domTestFiles', () => {
  const files = domTestFiles(resolve(import.meta.dirname, '..'));

  it('lists .test.ts files only, once each', () => {
    expect(files.length).toBeGreaterThan(0);
    expect(new Set(files).size).toBe(files.length);
    expect(files.every((file) => file.endsWith('.test.ts'))).toBe(true);
  });

  it('leaves out folders with their own test setup', () => {
    expect(
      files.some((file) => /(^|\/)(node_modules|functions)\//.test(file))
    ).toBe(false);
  });
});

it('runs without a DOM itself', () => {
  expect(typeof document).toBe('undefined');
});
