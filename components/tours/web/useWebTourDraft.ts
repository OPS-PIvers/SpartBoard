import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { GuidedLearningSet, WebTourPicture } from '@/types';
import { logError } from '@/utils/logError';
import {
  loadWebTourDraft,
  setWebTourCheckRun,
  setWebTourFixes,
  sweepWebTourPictures,
  watchWebTourDraft,
  WebTourSaveConflict,
} from '@/components/tours/webTours';
import { webTourEditorDevSeed } from './webEditorDevSeed';
import { saveStepDraft } from './webPictures';
import {
  newTourHistory,
  pushTourEdit,
  stepTourHistory,
  type TourHistory,
} from '@/components/tours/editor/shell/tourHistory';
import type { TourShellSaveState } from '@/components/tours/editor/shell/types';

export const SAVE_DELAY_MS = 800;

type Update = (s: GuidedLearningSet) => GuidedLearningSet;

const keepOnUndo = (
  restored: GuidedLearningSet,
  now: GuidedLearningSet
): GuidedLearningSet => {
  const out: GuidedLearningSet = { ...restored };
  for (const key of [
    'webTourChecked',
    'webSuggestions',
    'webFixDismissed',
    'webPicturesChecked',
    'webRevisionPictures',
  ] as const) {
    if (now[key] === undefined) delete out[key];
    else (out as unknown as Record<string, unknown>)[key] = now[key];
  }
  return out;
};

const pathsOf = (p: WebTourPicture | undefined): string[] =>
  !p ? [] : p.original ? [p.path, p.original.path] : [p.path];

const picturePaths = (set: GuidedLearningSet): string[] => [
  ...set.steps.flatMap((s) => pathsOf(s.web?.picture)),
  ...Object.values(set.webSuggestions ?? {}).flatMap((f) => pathsOf(f.picture)),
];

const sweep = (
  setId: string,
  opts: Parameters<typeof sweepWebTourPictures>[1]
): Promise<void> =>
  webTourEditorDevSeed()
    ? Promise.resolve()
    : sweepWebTourPictures(setId, opts).then(
        () => undefined,
        (err: unknown) => logError('web tour picture sweep', err, { setId })
      );

export function useWebTourDraft(
  initial: GuidedLearningSet,
  onLoadedElsewhere?: (by?: string) => void
) {
  const [set, setSet] = useState<GuidedLearningSet>(initial);
  const [saveState, setSaveState] = useState<TourShellSaveState>('saved');
  const [depth, setDepth] = useState({ past: 0, future: 0 });
  const latest = useRef(set);
  const dirty = useRef(false);
  const deleted = useRef(false);
  const inFlight = useRef<Promise<void> | null>(null);
  const failed = useRef(false);
  const history = useRef<TourHistory<GuidedLearningSet>>(newTourHistory());
  const replaced = useRef(new Set<string>());

  const batch = useRef<string | null>(null);
  const pushHistory = (prev: GuidedLearningSet, coalesce?: string) => {
    batch.current = null;
    picturePaths(prev).forEach((p) => replaced.current.add(p));
    const h = pushTourEdit(history.current, prev, coalesce, Date.now());
    history.current = h;
    setDepth({ past: h.past.length, future: 0 });
  };

  useLayoutEffect(() => {
    latest.current = set;
  }, [set]);

  const markDirty = (next: GuidedLearningSet) => {
    latest.current = next;
    dirty.current = true;
    setSaveState('saving');
    setSet(next);
  };

  const change = (update: Update, coalesce?: string) => {
    const prev = latest.current;
    const next = update(prev);
    if (next === prev) return;
    pushHistory(prev, coalesce);
    markDirty(next);
  };

  const restore = (from: 'past' | 'future') => {
    const stepped = stepTourHistory(history.current, from, latest.current);
    if (!stepped) return;
    batch.current = null;
    history.current = stepped.history;
    setDepth({
      past: stepped.history.past.length,
      future: stepped.history.future.length,
    });
    markDirty(keepOnUndo(stepped.value, latest.current));
  };

  const track = (saving: Promise<void>): Promise<void> => {
    const run = saving.then(
      () => {
        failed.current = false;
      },
      (err: unknown) => {
        failed.current = true;
        throw err;
      }
    );
    inFlight.current = run;
    void run
      .then(
        () => undefined,
        () => undefined
      )
      .finally(() => {
        if (inFlight.current === run) inFlight.current = null;
      });
    return run;
  };

  const seen = useRef(initial.updatedAt);
  const adopt = (saved: GuidedLearningSet) => {
    if (deleted.current || saved.updatedAt === seen.current) return;
    seen.current = saved.updatedAt;
    const words = (s: GuidedLearningSet) =>
      JSON.stringify([s.title, s.webGoal ?? '', s.webStartUrl ?? '', s.steps]);
    if (words(saved) === words(latest.current)) return;
    pushHistory(latest.current);
    latest.current = saved;
    setSet(saved);
    if (inFlight.current) {
      dirty.current = true;
      setSaveState('saving');
    }
    onLoadedElsewhere?.(
      saved.updatedByAt === saved.updatedAt ? saved.updatedByName : undefined
    );
  };
  const loadElsewhere = useEffectEvent(adopt);
  useEffect(() => {
    if (webTourEditorDevSeed()) return;
    return watchWebTourDraft(initial.id, loadElsewhere);
  }, [initial.id]);

  const loadAfterConflict = (setId: string): Promise<void> =>
    loadWebTourDraft(setId).then(
      (saved) => {
        if (saved) adopt(saved);
        if (!dirty.current) setSaveState('saved');
      },
      (err: unknown) => {
        logError('web tour draft reload', err, { setId });
        setSaveState('error');
      }
    );
  const conflictInSave = useEffectEvent(loadAfterConflict);

  useEffect(() => {
    if (!dirty.current) return;
    const timer = setTimeout(() => {
      if (deleted.current) return;
      dirty.current = false;
      void track(saveStepDraft(set, { base: seen.current })).then(
        () => {
          if (!dirty.current) setSaveState('saved');
        },
        (err: unknown) => {
          if (err instanceof WebTourSaveConflict) {
            void conflictInSave(set.id);
            return;
          }
          logError('web tour draft save', err, { setId: set.id });
          setSaveState('error');
        }
      );
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [set]);

  useEffect(() => {
    void sweep(initial.id, { keep: picturePaths(initial) });
  }, [initial]);

  useEffect(
    () => () => {
      if (deleted.current) return;
      const last = latest.current;
      const saving = dirty.current
        ? saveStepDraft(last, { base: seen.current })
        : Promise.resolve();
      dirty.current = false;
      saving.then(
        () =>
          deleted.current
            ? undefined
            : sweep(last.id, {
                keep: picturePaths(last),
                replaced: replaced.current,
              }),
        (err: unknown) => {
          if (err instanceof WebTourSaveConflict) return;
          logError('web tour draft save', err, { setId: last.id });
        }
      );
    },
    []
  );

  const saveNow = async (
    next: GuidedLearningSet,
    edit = true,
    inBatch?: string
  ) => {
    if (edit && next !== latest.current) {
      if (!inBatch || batch.current !== inBatch) pushHistory(latest.current);
      batch.current = inBatch ?? null;
    }
    latest.current = next;
    dirty.current = false;
    setSet(next);
    setSaveState('saving');
    try {
      await track(saveStepDraft(next, { base: seen.current }));
      if (!dirty.current) setSaveState('saved');
    } catch (err) {
      if (err instanceof WebTourSaveConflict) await loadAfterConflict(next.id);
      else setSaveState('error');
      throw err;
    }
  };

  const flush = async () => {
    if (deleted.current) throw new Error('Tour deleted');
    if (inFlight.current) await inFlight.current.catch(() => undefined);
    if (!dirty.current && !failed.current) return latest.current;
    await saveNow(latest.current, false);
    return latest.current;
  };

  const saveCheck = (update: Update) => {
    const next = update(latest.current);
    if (next === latest.current || !next.webTourChecked || deleted.current)
      return;
    latest.current = next;
    setSet(next);
    void setWebTourCheckRun(next.id, next.webTourChecked).catch(
      (err: unknown) => logError('web tour check save', err, { setId: next.id })
    );
  };

  const saveFixes = (update: Update) => {
    const next = update(latest.current);
    if (next === latest.current || deleted.current) return;
    latest.current = next;
    setSet(next);
    void setWebTourFixes(next).catch((err: unknown) =>
      logError('web tour fixes save', err, { setId: next.id })
    );
  };

  return {
    set,
    latest,
    deleted,
    saveState,
    change,
    saveNow,
    flush,
    saveCheck,
    saveFixes,
    drop: () => {
      deleted.current = true;
      dirty.current = false;
    },
    undrop: () => {
      deleted.current = false;
    },
    historyPicturePaths: (): string[] => {
      const h = history.current;
      return [...h.past, ...h.future].flatMap(picturePaths);
    },
    sweepAfterPublish: () => {
      const h = history.current;
      return sweep(latest.current.id, {
        keep: [...h.past, ...h.future, latest.current].flatMap(picturePaths),
      });
    },
    undo: () => restore('past'),
    redo: () => restore('future'),
    canUndo: depth.past > 0,
    canRedo: depth.future > 0,
  };
}
