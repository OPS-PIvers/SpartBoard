import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/locales/en.json';
import {
  CopyIndex,
  flattenLocale,
  loadCopyIndex,
  parseSayList,
} from './copyIndex';

const sayMd = readFileSync(
  resolve(process.cwd(), '.claude/rules/ui-copy.md'),
  'utf8'
);

describe('copyIndex', () => {
  it('flattens locale keys and drops plural suffixes', () => {
    expect(
      flattenLocale({
        a: { b: 'Hi', n_one: '{{count}} class', n_other: '{{count}} classes' },
      })
    ).toEqual([
      { source: 'locale', key: 'a.b', text: 'Hi' },
      { source: 'locale', key: 'a.n', text: '{{count}} class' },
      { source: 'locale', key: 'a.n', text: '{{count}} classes' },
    ]);
  });

  it('reads the Say list rows with their phrases', () => {
    const say = parseSayList(sayMd);
    const texts = say.map((e) => e.text);
    expect(texts).toContain('Select');
    expect(texts).toContain('Quiz is submitted when the quiz ends.');
    expect(texts).toContain('Submitted');
    expect(texts).not.toContain('Say');
    expect(texts.some((t) => /turn/i.test(t))).toBe(false);
    const select = say.find((e) => e.text === 'Select');
    expect(select?.key).toBe('Select');
  });

  it('matches exact and templated strings to their key', () => {
    const idx = new CopyIndex([
      { source: 'locale', key: 'x.saved', text: 'Saved' },
      {
        source: 'locale',
        key: 'x.count',
        text: '{{count}} of {{total}} submitted',
      },
      { source: 'locale', key: 'x.only', text: '{{name}}' },
    ]);
    expect(idx.match('  saved ')).toEqual({ source: 'locale', key: 'x.saved' });
    expect(idx.match('3 of 6 submitted')).toEqual({
      source: 'locale',
      key: 'x.count',
    });
    expect(idx.match('Ms. Lee')).toEqual({ source: 'new' });
  });

  it('searches by words and key, exact first', () => {
    const idx = new CopyIndex([...flattenLocale(en), ...parseSayList(sayMd)]);
    const hits = idx.search('submitted');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].text.toLowerCase()).toBe('submitted');
    expect(idx.search('   ')).toEqual([]);
  });

  it('loads both lists lazily', async () => {
    const idx = await loadCopyIndex();
    expect(idx.entries.some((e) => e.source === 'say-list')).toBe(true);
    expect(idx.entries.some((e) => e.source === 'locale')).toBe(true);
  });
});

describe('copyIndex ranking', () => {
  it('collapses duplicate plural rows and prefers the widget namespace', () => {
    const idx = new CopyIndex([
      ...flattenLocale({
        widgetSettings: { materials: { delete: 'Delete' } },
        common: { delete: 'Delete' },
        widgets: { poll: { delete: 'Delete' } },
        n_one: '{{count}} restricted',
        n_other: '{{count}} restricted',
      }),
    ]);
    expect(idx.match('Delete', 'poll')).toEqual({
      source: 'locale',
      key: 'widgets.poll.delete',
    });
    expect(idx.match('Delete', 'clock')).toEqual({
      source: 'locale',
      key: 'common.delete',
    });
    expect(idx.search('restricted')).toHaveLength(1);
  });
});

describe('copyIndex templates', () => {
  it('ignores templates that are mostly placeholder', () => {
    const idx = new CopyIndex([
      { source: 'locale', key: 'x.open', text: 'Open {{site}}' },
      { source: 'locale', key: 'x.ago', text: 'Saved {{n}} minutes ago' },
    ]);
    expect(idx.match('Open notebook to page 12')).toEqual({ source: 'new' });
    expect(idx.match('Saved 3 minutes ago')).toEqual({
      source: 'locale',
      key: 'x.ago',
    });
  });
});
