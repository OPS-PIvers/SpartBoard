import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

type LocaleFile = typeof en;

function getLeaf(root: unknown, path: string): string | undefined {
  let node: unknown = root;
  for (const segment of path.split('.')) {
    if (node == null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[segment];
  }
  return typeof node === 'string' ? node : undefined;
}

function collectLeafPaths(root: unknown, prefix = ''): string[] {
  if (root == null || typeof root !== 'object') return [];
  const paths: string[] = [];
  for (const [key, value] of Object.entries(root as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value != null && typeof value === 'object' && !Array.isArray(value)) {
      paths.push(...collectLeafPaths(value, path));
    } else {
      paths.push(path);
    }
  }
  return paths;
}

function interpolationVars(value: string | undefined): Set<string> {
  if (!value) return new Set();
  return new Set(value.match(/\{\{[^}]+\}\}/g) ?? []);
}

const NAMESPACE = 'plcDashboard.resources';

const EXPECTED_COGNATE_MATCHES: Record<string, string[]> = {
  de: ['kindBadge.quiz'],
  es: [],
  fr: ['kindBadge.quiz', 'kind.doc'],
};

describe('EN locale — plcDashboard.resources namespace exists', () => {
  it('the namespace itself is present (was entirely absent pre-fix)', () => {
    expect(
      (en.plcDashboard as Record<string, unknown>).resources,
      'en.plcDashboard.resources is missing — the whole PLC Resources ' +
        'feature has no real translation namespace, only inline defaultValue ' +
        'strings baked into component source'
    ).toBeDefined();
  });

  const leafPaths = collectLeafPaths(
    (en.plcDashboard as Record<string, unknown>).resources
  );

  it('has a substantial number of leaf keys (sanity check on this test itself)', () => {
    expect(leafPaths.length).toBeGreaterThanOrEqual(50);
  });

  it.each(leafPaths)('en: %s resolves to a non-empty string', (leaf) => {
    const value = getLeaf(en, `${NAMESPACE}.${leaf}`);
    expect(value, `en.${NAMESPACE}.${leaf} is missing or empty`).toBeTruthy();
  });
});

describe.each([
  { code: 'de', locale: de as unknown as LocaleFile },
  { code: 'es', locale: es as unknown as LocaleFile },
  { code: 'fr', locale: fr as unknown as LocaleFile },
])('$code locale — plcDashboard.resources translations', ({ code, locale }) => {
  const enLeafPaths = collectLeafPaths(
    (en.plcDashboard as Record<string, unknown>).resources
  );
  const cognateAllowlist = new Set(EXPECTED_COGNATE_MATCHES[code] ?? []);

  it.each(enLeafPaths)(`${code}: %s key is present`, (leaf) => {
    const value = getLeaf(locale, `${NAMESPACE}.${leaf}`);
    expect(value, `${code}.${NAMESPACE}.${leaf} is missing`).toBeDefined();
  });

  it.each(enLeafPaths)(
    `${code}: %s preserves EN interpolation variables`,
    (leaf) => {
      const enValue = getLeaf(en, `${NAMESPACE}.${leaf}`);
      const localeValue = getLeaf(locale, `${NAMESPACE}.${leaf}`);
      const enVars = interpolationVars(enValue);
      const localeVars = interpolationVars(localeValue);
      for (const v of enVars) {
        expect(
          localeVars.has(v),
          `${code}.${NAMESPACE}.${leaf} is missing interpolation var ${v} ` +
            `(en="${enValue}", ${code}="${localeValue}")`
        ).toBe(true);
      }
    }
  );

  it.each(enLeafPaths.filter((leaf) => !cognateAllowlist.has(leaf)))(
    `${code}: %s is not verbatim English`,
    (leaf) => {
      const enValue = getLeaf(en, `${NAMESPACE}.${leaf}`);
      const localeValue = getLeaf(locale, `${NAMESPACE}.${leaf}`);
      expect(
        localeValue,
        `${code}.${NAMESPACE}.${leaf} is missing — this test must not pass ` +
          `vacuously against an undefined value.`
      ).toBeTruthy();
      expect(
        localeValue,
        `${code}.${NAMESPACE}.${leaf} is still the verbatim EN string ` +
          `"${enValue}" — this key is present so i18next's defaultValue ` +
          `fallback never fires, and ${code} users silently see English.`
      ).not.toBe(enValue);
    }
  );

  it.each([...cognateAllowlist])(
    `${code}: %s is the documented intentional cognate match`,
    (leaf) => {
      const enValue = getLeaf(en, `${NAMESPACE}.${leaf}`);
      const localeValue = getLeaf(locale, `${NAMESPACE}.${leaf}`);
      expect(
        localeValue,
        `${code}.${NAMESPACE}.${leaf} was expected to intentionally match ` +
          `the EN cognate "${enValue}" but diverged to "${localeValue}" — ` +
          `update EXPECTED_COGNATE_MATCHES if this was a deliberate change.`
      ).toBe(enValue);
    }
  );
});
