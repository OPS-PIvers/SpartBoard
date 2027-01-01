import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { GuidedLearningSet } from '@/types';
import { AuthContext } from '@/context/AuthContextValue';
import { loadTourRuns } from '@/components/tours/tourRuns';
import {
  tourPublishStatus,
  type PublishedTour,
  type TourPublishStatus,
} from '@/components/tours/tourSnapshot';
import { watchAllPublicLinks } from '@/components/tours/publicLink/publicLinkStore';
import {
  publicLinkStatus,
  type PublicLinkRecord,
} from '@/components/tours/publicLink/publicLinkModel';
import { logError } from '@/utils/logError';
import { watchPublishedWebTours, watchTourStats } from './webTourListSources';
import type { TourCounts } from './useTourCounts';
import {
  webFieldStatsOf,
  type TourHealthCounts,
  type WebTourFieldStats,
} from '@/functions/src/shared/tour/webTourHealthRule';
import { stepStatusRows, tourStatus, type TourStatus } from './webTourStatus';
import { webToursDevSeed } from './webToursDevSeed';
import {
  freshStateOf,
  type FreshArticle,
  type FreshState,
} from './freshserviceArticles';

export interface TourRowData {
  loaded: boolean;
  live: PublishedTour | null;
  counts: TourCounts | null;
  field: WebTourFieldStats | null;
  link: { record: PublicLinkRecord | null; loaded: boolean };
}

export interface RowFacts {
  publish: TourPublishStatus | null;
  status: TourStatus;
  publicOn: boolean;
  fresh: FreshState;
}

export interface WebTourListEntry {
  data: TourRowData;
  facts: RowFacts;
}

interface Stats {
  version: number;
  counts: TourCounts | null;
  field: WebTourFieldStats | null;
}

export function fieldStatsOfHealth(
  health: TourHealthCounts,
  version: number
): WebTourFieldStats {
  if (health.v !== version) return webFieldStatsOf([], version);
  const steps = Object.entries(health.steps);
  return {
    runs: health.runs,
    done: health.done,
    misses: new Map(steps.map(([id, s]) => [id, s.misses])),
    weak: new Map(
      steps.map(([id, s]) => [id, { text: s.weak, css: 0, score: 0 }])
    ),
  };
}

function watchStats(
  setId: string,
  version: number,
  onChange: (patch: Partial<Stats>) => void
): () => void {
  let alive = true;
  let summarized = false;
  let asked = false;
  const readRuns = () => {
    if (asked) return;
    asked = true;
    const seed = webToursDevSeed();
    const load = seed
      ? Promise.resolve(seed.runs[setId] ?? [])
      : loadTourRuns(setId);
    const showRuns = (runs: Parameters<typeof webFieldStatsOf>[0]) => {
      if (alive && !summarized)
        onChange({ field: webFieldStatsOf(runs, version) });
    };
    load.then(showRuns, (err: unknown) => {
      logError('webTourList runs', err, { setId });
      showRuns([]);
    });
  };
  const stop = watchTourStats(
    setId,
    ({ counts, health, confirmed }) => {
      if (health) {
        summarized = true;
        onChange({ counts, field: fieldStatsOfHealth(health, version) });
        return;
      }
      onChange({ counts });
      if (confirmed) readRuns();
    },
    (err) => {
      logError('webTourList stats', err, { setId });
      readRuns();
    }
  );
  return () => {
    alive = false;
    stop();
  };
}

function useTourStats(
  targets: readonly (readonly [string, number])[]
): Readonly<Record<string, Stats>> {
  const [stats, setStats] = useState<Record<string, Stats>>({});
  const watching = useRef(
    new Map<string, { version: number; stop: () => void }>()
  );
  const key = JSON.stringify(targets);
  useEffect(() => {
    const wanted = new Map(JSON.parse(key) as [string, number][]);
    const current = watching.current;
    current.forEach((sub, id) => {
      if (wanted.get(id) === sub.version) return;
      sub.stop();
      current.delete(id);
    });
    wanted.forEach((version, id) => {
      if (current.has(id)) return;
      const stop = watchStats(id, version, (patch) =>
        setStats((all) => {
          const was =
            all[id]?.version === version
              ? all[id]
              : { version, counts: null, field: null };
          return { ...all, [id]: { ...was, ...patch } };
        })
      );
      current.set(id, { version, stop });
    });
  }, [key]);
  useEffect(() => {
    const current = watching.current;
    return () => {
      current.forEach((sub) => sub.stop());
      current.clear();
    };
  }, []);
  return stats;
}

export function useWebTourListData(
  tours: readonly GuidedLearningSet[] | null,
  {
    author,
    articles,
  }: {
    author: boolean;
    articles: Record<string, FreshArticle> | null;
  }
): ReadonlyMap<string, WebTourListEntry> {
  const [published, setPublished] = useState<ReadonlyMap<
    string,
    PublishedTour
  > | null>(null);
  const [links, setLinks] = useState<Readonly<
    Record<string, PublicLinkRecord>
  > | null>(null);
  const adminDoc = useContext(AuthContext)?.adminDoc ?? null;
  useEffect(
    () =>
      watchPublishedWebTours(adminDoc, setPublished, (err) =>
        logError('webTourList published', err)
      ),
    [adminDoc]
  );
  useEffect(() => {
    if (!author) return;
    return watchAllPublicLinks(adminDoc, setLinks, (err) => {
      logError('webTourList public links', err);
      setLinks({});
    });
  }, [author, adminDoc]);
  const stats = useTourStats(
    (tours ?? []).flatMap((t) => {
      const live = published?.get(t.id);
      return live ? [[t.id, live.publishedAt] as const] : [];
    })
  );
  const compared = useMemo(
    () =>
      new Map(
        (tours ?? []).map((set) => {
          const live = published?.get(set.id) ?? null;
          const record = links?.[set.id] ?? null;
          return [
            set.id,
            {
              live,
              record,
              publish: published ? tourPublishStatus(set, live) : null,
              publicOn:
                !!published &&
                publicLinkStatus(
                  record,
                  live?.set ?? null,
                  window.location.origin
                ).kind === 'on',
            },
          ] as const;
        })
      ),
    [tours, published, links]
  );
  return new Map(
    (tours ?? []).flatMap((set) => {
      const tour = compared.get(set.id);
      if (!tour) return [];
      const { live, record, publish, publicOn } = tour;
      const own =
        live && stats[set.id]?.version === live.publishedAt
          ? stats[set.id]
          : null;
      const runStats = own?.field ?? null;
      const entry: WebTourListEntry = {
        data: {
          loaded: !!published,
          live,
          counts: own?.counts ?? null,
          field: runStats,
          link: { record, loaded: links !== null },
        },
        facts: {
          publish,
          status: tourStatus(set, stepStatusRows(set, runStats)),
          publicOn,
          fresh: freshStateOf(articles?.[set.id], live?.publishedAt ?? null),
        },
      };
      return [[set.id, entry] as const];
    })
  );
}
