import { useCallback, useEffect, useState } from 'react';
import type { WidgetType } from '@/types';

export type ChangelogHighlightType = 'feature' | 'improvement' | 'fix';

export interface ChangelogHighlight {
  type: ChangelogHighlightType;
  text: string;
}

export interface ChangelogBulletChild {
  text: string;
}

export interface ChangelogBullet {
  text: string;
  items?: ChangelogBulletChild[];
}

export interface ChangelogThemedSection {
  type: ChangelogHighlightType;
  subtitle?: string;
  items: ChangelogBullet[];
}

export interface ChangelogWidgetNote {
  id: string;
  widget: WidgetType;
  date: string;
  text: string;
  feature?: string;
  tourSetId?: string;
}

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  overview?: ChangelogThemedSection[];
  details: ChangelogHighlight[];
  tourSetId?: string;
}

interface ChangelogFile {
  entries: ChangelogEntry[];
  widgetNotes?: ChangelogWidgetNote[];
}

const LAST_SEEN_KEY = 'whatsnew-last-seen';
const WHATSNEW_SEEN_EVENT = 'whatsnew-seen';
const CHANGELOG_ENDPOINT = '/changelog.json';
const FETCH_TIMEOUT_MS = 5000;

let changelogPromise: Promise<ChangelogFile> | null = null;

const fetchChangelog = (): Promise<ChangelogFile> => {
  if (changelogPromise) return changelogPromise;

  const url = new URL(CHANGELOG_ENDPOINT, window.location.origin);
  url.searchParams.set('t', Date.now().toString());

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  changelogPromise = fetch(url, {
    cache: 'no-store',
    signal: controller.signal,
  })
    .then((res) => {
      clearTimeout(timeoutId);
      if (!res.ok) {
        throw new Error(`changelog fetch failed: ${res.status}`);
      }
      return res.json() as Promise<ChangelogFile>;
    })
    .catch((err: unknown) => {
      clearTimeout(timeoutId);
      changelogPromise = null;
      throw err;
    });

  return changelogPromise;
};

const normalizeEntries = (raw: ChangelogEntry[]): ChangelogEntry[] => {
  const result: ChangelogEntry[] = [];
  for (const entry of raw) {
    const details = Array.isArray(entry.details) ? entry.details : [];

    let overview = entry.overview;
    if (overview !== undefined) {
      if (!Array.isArray(overview) || overview.length === 0) {
        console.warn(
          `changelog.json entry "${entry.version}" has an empty overview ` +
            `array — treating as no overview.`
        );
        overview = undefined;
      } else {
        const sectionsWithItems = overview.filter((section) => {
          if (Array.isArray(section.items) && section.items.length > 0) {
            return true;
          }
          console.warn(
            `changelog.json entry "${entry.version}" has an empty overview ` +
              `section (type: ${section.type}, subtitle: ${section.subtitle ?? '<none>'}) — section dropped.`
          );
          return false;
        });
        overview = sectionsWithItems.length > 0 ? sectionsWithItems : undefined;
      }
    }

    if (details.length === 0 && overview === undefined) {
      console.warn(
        `changelog.json entry "${entry.version}" has no overview or details — dropped.`
      );
      continue;
    }

    result.push({ ...entry, overview, details });
  }
  return result;
};

const isWidgetNote = (n: unknown): n is ChangelogWidgetNote => {
  if (typeof n !== 'object' || n === null) return false;
  const note = n as Record<string, unknown>;
  return (
    typeof note.id === 'string' &&
    typeof note.widget === 'string' &&
    typeof note.date === 'string' &&
    typeof note.text === 'string' &&
    note.text.trim() !== '' &&
    (note.feature === undefined || typeof note.feature === 'string') &&
    (note.tourSetId === undefined || typeof note.tourSetId === 'string')
  );
};

export const useChangelog = () => {
  const [entries, setEntries] = useState<ChangelogEntry[]>([]);
  const [widgetNotes, setWidgetNotes] = useState<ChangelogWidgetNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchChangelog()
      .then((data) => {
        if (cancelled) return;
        const raw = Array.isArray(data.entries) ? data.entries : [];
        const next = normalizeEntries(raw);
        for (let i = 0; i < next.length - 1; i += 1) {
          if (next[i].date < next[i + 1].date) {
            console.warn(
              `changelog.json entries appear out of order at index ${i}: ` +
                `"${next[i].version}" (${next[i].date}) should not precede ` +
                `"${next[i + 1].version}" (${next[i + 1].date}). ` +
                `Entries must be newest-first.`
            );
            break;
          }
        }
        setEntries(next);
        setWidgetNotes(
          Array.isArray(data.widgetNotes)
            ? data.widgetNotes.filter(isWidgetNote)
            : []
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err : new Error(String(err)));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const entriesSinceCurrent = useCallback(
    (currentVersion: string): ChangelogEntry[] => {
      if (entries.length === 0) return [];
      const idx = entries.findIndex((e) => e.version === currentVersion);
      if (idx === -1) return entries;
      return entries.slice(0, idx);
    },
    [entries]
  );

  const latestVersion = entries[0]?.version ?? null;

  return {
    entries,
    widgetNotes,
    loading,
    error,
    latestVersion,
    entriesSinceCurrent,
  };
};

export const readLastSeenVersion = (): string | null => {
  try {
    return localStorage.getItem(LAST_SEEN_KEY);
  } catch {
    return null;
  }
};

export const writeLastSeenVersion = (version: string | null): void => {
  if (!version) return;
  try {
    localStorage.setItem(LAST_SEEN_KEY, version);
  } catch {
    // localStorage may be unavailable (private mode); silently no-op.
  }
  try {
    window.dispatchEvent(
      new CustomEvent(WHATSNEW_SEEN_EVENT, { detail: version })
    );
  } catch {
    // CustomEvent unavailable in some non-browser test envs; ignore.
  }
};

export const WHATSNEW_SEEN_EVENT_NAME = WHATSNEW_SEEN_EVENT;
export const WHATSNEW_LAST_SEEN_STORAGE_KEY = LAST_SEEN_KEY;

export const __resetChangelogCacheForTests = (): void => {
  changelogPromise = null;
};
