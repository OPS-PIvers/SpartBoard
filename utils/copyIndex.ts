// Playground word search (plan D23): every string in locales/en.json plus the ui-copy Say list.

import type { PieceCopy } from '@/types/sketch';

export interface CopyEntry {
  source: 'locale' | 'say-list';
  /** Locale key (plural suffix removed), or the Say list row it came from. */
  key: string;
  text: string;
}

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;
const PLACEHOLDER = /\{\{\s*[\w.]+\s*\}\}/g;
const HAS_PLACEHOLDER = /\{\{\s*[\w.]+\s*\}\}/;

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** Flattens nested locale JSON into one entry per string leaf. */
export function flattenLocale(data: unknown, prefix = ''): CopyEntry[] {
  if (typeof data === 'string') {
    return prefix
      ? [
          {
            source: 'locale',
            key: prefix.replace(PLURAL_SUFFIX, ''),
            text: data,
          },
        ]
      : [];
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return [];
  }
  return Object.entries(data).flatMap(([k, v]) =>
    flattenLocale(v, prefix ? `${prefix}.${k}` : k)
  );
}

const cleanPhrase = (s: string): string =>
  s
    .replace(/\([^)]*\)/g, '')
    .replace(/[`*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Reads the Say column of the table in .claude/rules/ui-copy.md. */
export function parseSayList(markdown: string): CopyEntry[] {
  const out: CopyEntry[] = [];
  let inTable = false;
  for (const line of markdown.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) {
      inTable = false;
      continue;
    }
    const cells = trimmed
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells[0] === 'Say') {
      inTable = true;
      continue;
    }
    if (!inTable || !cells[0] || /^-+$/.test(cells[0])) continue;
    const row = cells[0];
    const quoted = [...row.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const rest = row.replace(/"[^"]*"/g, '');
    const parts = rest
      .split(/;/)
      .flatMap((p) => (p.includes(':') ? [p] : p.split(' / ')));
    const phrases = [...parts.map(cleanPhrase), ...quoted.map(cleanPhrase)];
    const seen = new Set<string>();
    for (const text of phrases) {
      if (!text || text === ',' || seen.has(text)) continue;
      seen.add(text);
      out.push({ source: 'say-list', key: row, text });
    }
  }
  return out;
}

const escapeRe = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Orders candidates: the widget's own namespace, then common keys, then the rest. */
const rankForWidget = (
  candidates: readonly CopyEntry[],
  widgetType?: string
): CopyEntry[] => {
  const own = widgetType ? squash(widgetType) : '';
  const score = (e: CopyEntry): number => {
    if (e.source !== 'locale') return 3;
    const parts = e.key.split('.').map(squash);
    if (own && parts.slice(0, -1).includes(own)) return 0;
    if (parts[0] === 'common') return 1;
    return 2;
  };
  return [...candidates].sort((a, b) => score(a) - score(b));
};

export class CopyIndex {
  readonly entries: readonly CopyEntry[];
  private readonly exact = new Map<string, CopyEntry[]>();
  private readonly templates: {
    re: RegExp;
    literal: number;
    entry: CopyEntry;
  }[] = [];
  private readonly searchText: string[];

  constructor(all: readonly CopyEntry[]) {
    // Plural forms with the same text collapse to one entry.
    const seen = new Set<string>();
    const entries = all.filter((e) => {
      const id = `${e.source}|${e.key}|${e.text}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    this.entries = entries;
    for (const entry of entries) {
      const n = norm(entry.text);
      if (!n) continue;
      const list = this.exact.get(n);
      if (list) list.push(entry);
      else this.exact.set(n, [entry]);
      if (HAS_PLACEHOLDER.test(entry.text)) {
        const pattern = norm(entry.text)
          .split(PLACEHOLDER)
          .map(escapeRe)
          .join('.+?');
        const literal = n.replace(PLACEHOLDER, '').trim().length;
        // A template that is mostly placeholder would match unrelated text.
        if (literal >= 3) {
          this.templates.push({
            re: new RegExp(`^${pattern}$`),
            literal,
            entry,
          });
        }
      }
    }
    this.searchText = entries.map(
      (e) => `${norm(e.text)} ${e.key.toLowerCase()}`
    );
  }

  /** The app string a run of on-screen text came from, preferring the widget's own keys, or new copy. */
  match(text: string, widgetType?: string): PieceCopy {
    const n = norm(text);
    // Numbers and symbols alone ("1", "·") are data, not app strings.
    if (!/\p{L}/u.test(n)) return { source: 'new' };
    const candidates =
      this.exact.get(n) ??
      this.templates
        .filter((t) => t.literal * 2 >= n.length && t.re.test(n))
        .map((t) => t.entry);
    const hit = rankForWidget(candidates, widgetType)[0];
    return hit ? { source: hit.source, key: hit.key } : { source: 'new' };
  }

  /** Strings whose words or key contain every search word; exact starts rank first. */
  search(query: string, limit = 40): CopyEntry[] {
    const words = norm(query).split(' ').filter(Boolean);
    if (!words.length) return [];
    const n = norm(query);
    const hits: { entry: CopyEntry; rank: number }[] = [];
    this.searchText.forEach((hay, i) => {
      if (!words.every((w) => hay.includes(w))) return;
      const text = norm(this.entries[i].text);
      const rank =
        (text === n ? 0 : text.startsWith(n) ? 1 : 2) * 1000 + text.length;
      hits.push({ entry: this.entries[i], rank });
    });
    return hits
      .sort((a, b) => a.rank - b.rank)
      .slice(0, limit)
      .map((h) => h.entry);
  }

  /** Looks up the entry a Piece's copy points at. */
  find(copy: PieceCopy, text: string): CopyEntry | undefined {
    if (copy.source === 'new') return undefined;
    return (
      this.entries.find(
        (e) => e.source === copy.source && e.key === copy.key && e.text === text
      ) ??
      this.entries.find((e) => e.source === copy.source && e.key === copy.key)
    );
  }
}

let loading: Promise<CopyIndex> | null = null;

/** Loads both word lists once, on first use. */
export function loadCopyIndex(): Promise<CopyIndex> {
  loading ??= Promise.all([
    import('@/locales/en.json'),
    import('@/.claude/rules/ui-copy.md?raw'),
  ])
    .then(
      ([locale, say]) =>
        new CopyIndex([
          ...flattenLocale(locale.default),
          ...parseSayList(say.default),
        ])
    )
    .catch((err: unknown) => {
      loading = null;
      throw err;
    });
  return loading;
}
