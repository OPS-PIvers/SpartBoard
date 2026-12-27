import { describe, expect, it } from 'vitest';
import { changedFiles, versionRose, type Dist } from './versionBump.ts';

const manifest = (version: string, extra: object = {}) =>
  Buffer.from(JSON.stringify({ name: 'SpartBoard', version, ...extra }));

const dist = (files: Record<string, Buffer> = {}): Dist =>
  new Map(
    Object.entries({
      'manifest.json': manifest('0.1.9'),
      'overlay.js': Buffer.from('a'),
      'fonts/a.woff2': Buffer.from([0xff, 0x00]),
      ...files,
    })
  );

describe('changedFiles', () => {
  it('ignores the manifest version', () => {
    expect(
      changedFiles(dist(), dist({ 'manifest.json': manifest('0.1.10') }))
    ).toEqual([]);
  });

  it('names other manifest fields', () => {
    const head = dist({
      'manifest.json': manifest('0.1.9', { permissions: ['tabs'] }),
    });
    expect(changedFiles(dist(), head)).toEqual(['manifest.json']);
  });

  it('compares bytes that decode to the same text', () => {
    const head = dist({ 'fonts/a.woff2': Buffer.from([0xfe, 0x00]) });
    expect(changedFiles(dist(), head)).toEqual(['fonts/a.woff2']);
  });

  it('names added and removed files', () => {
    const head = dist({ 'new.js': Buffer.from('b') });
    head.delete('overlay.js');
    expect(changedFiles(dist(), head)).toEqual(['new.js', 'overlay.js']);
  });
});

describe('versionRose', () => {
  it('compares each part as a number', () => {
    expect(versionRose('0.1.9', '0.1.10')).toBe(true);
    expect(versionRose('0.1.9', '0.1.9')).toBe(false);
    expect(versionRose('0.1.9', '0.1.8')).toBe(false);
  });
});
