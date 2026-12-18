// Staff wording (`staffCopy`) replaces student wording on staff activity pages, key for key.
import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

type Json = Record<string, unknown>;

const leaves = (obj: Json, prefix = ''): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') Object.assign(out, leaves(v as Json, path));
    else if (typeof v === 'string') out[path] = v;
  }
  return out;
};
const placeholders = (s: string) =>
  [...s.matchAll(/\{\{\s*\w+\s*\}\}/g)].map((m) => m[0]).sort();

describe.each([
  { code: 'en', locale: en },
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code staffCopy', ({ locale }) => {
  const staff = leaves(locale.staffCopy);
  const base = leaves(
    Object.fromEntries(
      Object.entries(locale).filter(([k]) => k !== 'staffCopy')
    )
  );

  it('has the same keys as English', () => {
    expect(Object.keys(staff).sort()).toEqual(
      Object.keys(leaves((en as Json).staffCopy as Json)).sort()
    );
  });

  it('only replaces existing strings, keeping their placeholders', () => {
    for (const [path, value] of Object.entries(staff)) {
      expect(base[path], path).toBeTypeOf('string');
      expect(placeholders(value), path).toEqual(placeholders(base[path]));
    }
  });

  it('never mentions a teacher', () => {
    for (const [path, value] of Object.entries(staff))
      expect(value.toLowerCase(), path).not.toMatch(
        /teacher|lehrkraft|maestro|docente|enseignant/
      );
  });
});
