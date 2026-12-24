import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  deleteField,
  doc,
  onSnapshot,
  runTransaction,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  SKETCHES_COLLECTION,
  SKETCH_SCHEMA_VERSION,
  type Sketch,
  type SketchPerson,
} from '@/types/sketch';
import { capPictures, parseSketch } from '@/utils/sketch';
import { fitWidgetFrames, piecesFingerprint } from './sketchOps';
import { tidyUnpackedFrames } from './frameLayers';
import { capBases, utf8Bytes } from '@/utils/sketchChanges';

const MAX_STORED_BYTES = 950_000;
import { logError } from '@/utils/logError';

const SAVE_DELAY_MS = 600;
const RETRY_DELAY_MS = 3000;
const DOC_LIMIT_BYTES = 1_000_000;
const REFUSED_CODES = new Set([
  'permission-denied',
  'unauthenticated',
  'invalid-argument',
]);

const EDITOR_FIELDS = [
  'schemaVersion',
  'title',
  'updatedAt',
  'updatedBy',
  'frames',
  'pieces',
  'instructions',
  'chosenFrameId',
];

export const editorUpdate = (s: Sketch): Record<string, unknown> => {
  const stored = toStored(s);
  return Object.fromEntries(
    EDITOR_FIELDS.map((f) => [f, f in stored ? stored[f] : deleteField()])
  );
};

const errorCode = (err: unknown): string | null =>
  typeof err === 'object' &&
  err !== null &&
  'code' in err &&
  typeof err.code === 'string'
    ? err.code
    : null;

export const isOverDocLimit = (s: Sketch): boolean =>
  utf8Bytes(JSON.stringify(toStored(s))) > DOC_LIMIT_BYTES;

const isNotFound = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  'code' in err &&
  err.code === 'not-found';

const withServerFields = (mine: Sketch, remote: Sketch): Sketch => ({
  ...mine,
  status: remote.status,
  builtPrUrl: remote.builtPrUrl,
  picturePath: remote.picturePath,
  pictureUpdatedAt: remote.pictureUpdatedAt,
  createdBy: remote.createdBy,
  createdAt: remote.createdAt,
});
const HISTORY_LIMIT = 100;

export type SaveState =
  'saved' | 'saving' | 'error' | 'too-big' | 'refused' | 'newer' | 'conflict';
export type LoadState =
  'loading' | 'ready' | 'missing' | 'deleted' | 'stale' | 'error';

const sortKeys = (_key: string, value: unknown): unknown =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      )
    : value;

const contentKey = (s: Sketch): string => {
  const c = readSketch(s.id, toStored(s));
  return JSON.stringify(
    [
      s.schemaVersion,
      c.title,
      c.frames,
      c.pieces,
      c.instructions,
      c.chosenFrameId ?? null,
    ],
    sortKeys
  );
};

export interface SketchSnapshot {
  sketch: Sketch | null;
  fromCache: boolean;
  hasPendingWrites: boolean;
}

export type SketchWriteResult =
  'saved' | 'gone' | 'stale' | 'refused' | { theirs: Sketch };

export const sketchStamp = (s: Sketch): string =>
  `${s.updatedAt}:${s.updatedBy.uid}`;

export interface SketchStore {
  subscribe: (
    id: string,
    next: (snap: SketchSnapshot) => void,
    fail: (err: unknown) => void
  ) => () => void;
  write: (s: Sketch, known: ReadonlySet<string>) => Promise<SketchWriteResult>;
}

const readSketch = (id: string, data: unknown): Sketch =>
  tidyUnpackedFrames(fitWidgetFrames(parseSketch(id, data)), piecesFingerprint);

export const firestoreSketchStore: SketchStore = {
  subscribe: (id, next, fail) =>
    onSnapshot(
      doc(db, SKETCHES_COLLECTION, id),
      (snap) =>
        next({
          sketch: snap.exists() ? readSketch(snap.id, snap.data()) : null,
          fromCache: snap.metadata.fromCache,
          hasPendingWrites: snap.metadata.hasPendingWrites,
        }),
      fail
    ),
  write: async (s, known) => {
    const ref = doc(db, SKETCHES_COLLECTION, s.id);
    try {
      return await runTransaction(
        db,
        async (tx): Promise<SketchWriteResult> => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return 'gone';
          const stored = readSketch(s.id, snap.data());
          if (!known.has(sketchStamp(stored))) return { theirs: stored };
          tx.update(ref, editorUpdate(s));
          return 'saved';
        }
      );
    } catch (err) {
      if (isNotFound(err)) return 'gone';
      throw err;
    }
  },
};

export const toStored = (s: Sketch): Record<string, unknown> => {
  const { id: _id, ...rest } = s;
  const out = { ...rest, pieces: capPictures(rest.pieces) };
  const text = JSON.stringify(out);
  const fits = utf8Bytes(text) <= MAX_STORED_BYTES;
  return JSON.parse(
    fits
      ? text
      : JSON.stringify({ ...out, frames: capBases(out.frames, false) })
  ) as Record<string, unknown>;
};

export interface SketchEditor {
  sketch: Sketch | null;
  load: LoadState;
  save: SaveState;
  canUndo: boolean;
  canRedo: boolean;
  commit: (fn: (s: Sketch) => Sketch) => void;
  beginGesture: () => void;
  preview: (fn: (s: Sketch) => Sketch) => void;
  endGesture: () => void;
  undo: () => void;
  redo: () => void;
  saveNow: () => Promise<boolean>;
  reloadTheirs: () => void;
  keepMine: () => void;
}

export function useSketchEditor(
  sketchId: string,
  person: SketchPerson,
  store: SketchStore = firestoreSketchStore
): SketchEditor {
  const [sketch, setSketch] = useState<Sketch | null>(null);
  const [load, setLoad] = useState<LoadState>('loading');
  const [save, setSave] = useState<SaveState>('saved');
  const past = useRef<Sketch[]>([]);
  const future = useRef<Sketch[]>([]);
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const syncHist = () =>
    setHist({ undo: past.current.length, redo: future.current.length });
  const present = useRef<Sketch | null>(null);
  const gestureBase = useRef<Sketch | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<unknown> | null>(null);
  const personRef = useRef(person);
  const gone = useRef(false);
  const known = useRef(new Set<string>());
  const theirs = useRef<Sketch | null>(null);
  const baseContent = useRef('');
  const reloads = useRef(0);
  const adopt = useCallback((next: Sketch) => {
    known.current.add(sketchStamp(next));
    baseContent.current = contentKey(next);
    theirs.current = null;
    past.current = [];
    future.current = [];
    setHist({ undo: 0, redo: 0 });
    present.current = next;
    setSketch(next);
  }, []);
  const markGone = useCallback(() => {
    gone.current = true;
    dirty.current = false;
    if (timer.current) clearTimeout(timer.current);
    setLoad('deleted');
  }, []);
  const markStale = useCallback(() => {
    gone.current = true;
    dirty.current = false;
    if (timer.current) clearTimeout(timer.current);
    setLoad('stale');
  }, []);

  useEffect(() => {
    personRef.current = person;
  }, [person]);

  const flushRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    while (inFlight.current) await inFlight.current.catch(() => undefined);
    const s = present.current;
    if (!s || !dirty.current || gone.current || theirs.current) return;
    if (s.schemaVersion > SKETCH_SCHEMA_VERSION) {
      setSave('newer');
      return;
    }
    if (isOverDocLimit(s)) {
      setSave('too-big');
      return;
    }
    dirty.current = false;
    setSave('saving');
    const stamped: Sketch = {
      ...s,
      updatedAt: Date.now(),
      updatedBy: personRef.current,
    };
    present.current = stamped;
    known.current.add(sketchStamp(stamped));
    let write: Promise<SketchWriteResult> | null = null;
    const reloadsAtStart = reloads.current;
    const writeAgain = () => {
      dirty.current = true;
      setSave('saving');
      void flushRef.current();
    };
    try {
      write = store.write(stamped, new Set(known.current));
      inFlight.current = write;
      const result = await write;
      if (result === 'gone') {
        markGone();
        return;
      }
      if (result === 'stale' || result === 'refused') {
        markStale();
        return;
      }
      if (typeof result === 'object') {
        if (reloads.current !== reloadsAtStart) return;
        const other = sketchStamp(result.theirs);
        if (
          known.current.has(other) ||
          contentKey(result.theirs) === baseContent.current
        ) {
          known.current.add(other);
          writeAgain();
          return;
        }
        theirs.current ??= result.theirs;
        dirty.current = true;
        setSave('conflict');
        return;
      }
      if (reloads.current === reloadsAtStart)
        baseContent.current = contentKey(stamped);
      if (theirs.current) {
        if (dirty.current || gestureBase.current) return;
        adopt(theirs.current);
      }
      if (!dirty.current) setSave('saved');
    } catch (err) {
      if (reloads.current !== reloadsAtStart) return;
      dirty.current = true;
      const code = errorCode(err);
      const tooBig =
        code === 'invalid-argument' &&
        err instanceof Error &&
        /size|too large|exceed|bytes/i.test(err.message);
      if (theirs.current) {
        setSave('conflict');
        return;
      }
      setSave(
        tooBig
          ? 'too-big'
          : code && REFUSED_CODES.has(code)
            ? 'refused'
            : 'error'
      );
      logError('playground.saveSketch', err);
    } finally {
      if (inFlight.current === write) inFlight.current = null;
    }
  }, [adopt, markGone, markStale, store]);

  useLayoutEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  useEffect(() => {
    if (save !== 'error') return;
    const retry = setTimeout(() => void flush(), RETRY_DELAY_MS);
    return () => clearTimeout(retry);
  }, [save, flush]);

  const schedule = useCallback(() => {
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    if (theirs.current) {
      setSave('conflict');
      return;
    }
    setSave('saving');
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  }, [flush]);

  const saveNow = useCallback(async () => {
    await inFlight.current?.catch(() => undefined);
    await flush();
    return !dirty.current;
  }, [flush]);

  useEffect(() => {
    const unsub = store.subscribe(
      sketchId,
      (snap) => {
        const remote = snap.sketch;
        if (!remote) {
          if (!present.current) setLoad('missing');
          else if (!snap.fromCache) markGone();
          return;
        }
        const mine = present.current;
        if (!mine) {
          adopt(remote);
          setLoad('ready');
          return;
        }
        const editing = dirty.current || !!gestureBase.current;
        const unseen = !known.current.has(sketchStamp(remote));
        const serverFieldsOnly =
          unseen && contentKey(remote) === baseContent.current;
        if (serverFieldsOnly) known.current.add(sketchStamp(remote));
        const foreign = unseen && !serverFieldsOnly;
        const ownEcho =
          remote.updatedAt === mine.updatedAt &&
          remote.updatedBy.uid === mine.updatedBy.uid;
        const keepShowingMine = foreign
          ? editing || !!inFlight.current
          : serverFieldsOnly || editing || snap.hasPendingWrites || ownEcho;
        if (keepShowingMine) {
          if (foreign) {
            theirs.current = remote;
            if (editing) setSave('conflict');
          }
          const merged = withServerFields(mine, remote);
          present.current = merged;
          setSketch(merged);
          setLoad('ready');
          return;
        }
        adopt(remote);
        setSave('saved');
        setLoad('ready');
      },
      (err) => {
        logError('playground.loadSketch', err);
        setLoad('error');
      }
    );
    return () => {
      unsub();
      void flush();
    };
  }, [sketchId, adopt, flush, markGone, store]);

  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!dirty.current && !inFlight.current) return;
      void flush();
      e.preventDefault();
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    window.addEventListener('beforeunload', onLeave);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('beforeunload', onLeave);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [flush]);

  const set = (next: Sketch) => {
    present.current = next;
    setSketch(next);
  };

  const pushPast = (s: Sketch) => {
    past.current = [...past.current.slice(-HISTORY_LIMIT + 1), s];
  };

  const commit = useCallback(
    (fn: (s: Sketch) => Sketch) => {
      const cur = present.current;
      if (!cur) return;
      const next = fn(cur);
      if (next === cur) return;
      pushPast(cur);
      future.current = [];
      syncHist();
      set(next);
      schedule();
    },
    [schedule]
  );

  const beginGesture = useCallback(() => {
    gestureBase.current = present.current;
  }, []);

  const preview = useCallback((fn: (s: Sketch) => Sketch) => {
    const cur = present.current;
    if (!cur) return;
    set(fn(cur));
  }, []);

  const reloadTheirs = useCallback(() => {
    const next = theirs.current;
    if (!next) return;
    if (timer.current) clearTimeout(timer.current);
    dirty.current = false;
    gestureBase.current = null;
    reloads.current += 1;
    adopt(next);
    setSave('saved');
  }, [adopt]);

  const keepMine = useCallback(() => {
    const other = theirs.current;
    const mine = present.current;
    if (!other || !mine) return;
    known.current.add(sketchStamp(other));
    baseContent.current = contentKey(other);
    theirs.current = null;
    set(withServerFields(mine, other));
    schedule();
    void flush();
  }, [flush, schedule]);

  const endGesture = useCallback(() => {
    const base = gestureBase.current;
    gestureBase.current = null;
    if (!base) return;
    if (base === present.current) {
      if (!dirty.current && !inFlight.current) reloadTheirs();
      return;
    }
    pushPast(base);
    future.current = [];
    syncHist();
    schedule();
  }, [reloadTheirs, schedule]);

  const undo = useCallback(() => {
    const cur = present.current;
    const prev = past.current[past.current.length - 1];
    if (!cur || !prev) return;
    past.current = past.current.slice(0, -1);
    future.current = [cur, ...future.current];
    syncHist();
    set(prev);
    schedule();
  }, [schedule]);

  const redo = useCallback(() => {
    const cur = present.current;
    const [next, ...rest] = future.current;
    if (!cur || !next) return;
    future.current = rest;
    pushPast(cur);
    syncHist();
    set(next);
    schedule();
  }, [schedule]);

  return {
    sketch,
    load,
    save,
    canUndo: hist.undo > 0,
    canRedo: hist.redo > 0,
    commit,
    beginGesture,
    preview,
    endGesture,
    undo,
    redo,
    saveNow,
    reloadTheirs,
    keepMine,
  };
}
