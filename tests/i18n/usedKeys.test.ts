import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript/ast';
import {
  literalPropertyName,
  parseTypescript,
} from '@/scripts/parseTypescript';
import { describe, expect, it } from 'vitest';
import en from '@/locales/en.json';

const ROOT = path.resolve(import.meta.dirname, '../..');

const SKIPPED_DIRS = new Set([
  'node_modules',
  'functions',
  'extension',
  'tests',
  'scripts',
  'dist',
  'coverage',
]);

const LITERAL_T_CALL = /\bt\(\s*['"][\w-]+\./;

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return SKIPPED_DIRS.has(entry.name) || entry.name.startsWith('.')
        ? []
        : sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) && !/\.(test|spec|d)\./.test(entry.name)
      ? [full]
      : [];
  });

const isTranslate = (callee: ts.Expression) =>
  (ts.isIdentifier(callee) && callee.text === 't') ||
  (ts.isPropertyAccessExpression(callee) && callee.name.text === 't');

const hasFallback = (argument: ts.Expression | undefined) => {
  if (!argument) return false;
  if (ts.isObjectLiteralExpression(argument)) {
    return argument.properties.some((property) =>
      literalPropertyName(property)?.startsWith('defaultValue')
    );
  }
  return (
    ts.isStringLiteralLikeNode(argument) ||
    ts.isTemplateExpression(argument) ||
    ts.isBinaryExpression(argument) ||
    ts.isConditionalExpression(argument)
  );
};

const requiredKeys = (file: string): string[] => {
  const text = readFileSync(file, 'utf8');
  if (!LITERAL_T_CALL.test(text)) return [];
  const keys: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && isTranslate(node.expression)) {
      const [key, options] = node.arguments;
      if (
        key &&
        ts.isStringLiteralLikeNode(key) &&
        /^[\w-]+(\.[\w-]+)+$/.test(key.text) &&
        !hasFallback(options)
      ) {
        keys.push(key.text);
      }
    }
    node.forEachChild(visit);
  };
  visit(parseTypescript(file, text));
  return keys;
};

const lookup = (key: string) =>
  key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      en
    );

const exists = (key: string) =>
  lookup(key) !== undefined ||
  (lookup(`${key}_one`) !== undefined && lookup(`${key}_other`) !== undefined);

describe('translation keys used in the app', () => {
  it('all exist in en.json', () => {
    const calls = sourceFiles(ROOT).flatMap((file) =>
      requiredKeys(file).map((key) => ({
        key,
        file: path.relative(ROOT, file),
      }))
    );

    expect(calls.length).toBeGreaterThan(2000);
    expect(
      calls
        .filter(({ key }) => !exists(key))
        .map(({ key, file }) => `${key} (${file})`)
    ).toEqual([]);
  }, 60_000);
});
