// Live Sketch document with autosave and undo (UI_PLAYGROUND.md D6).
import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteField, doc, onSnapshot, updateDoc } from 'firebase/firestore';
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

/** Under Firestore's 1 MiB document limit, with room for its own overhead. */
const MAX_STORED_BYTES = 950_000;
import { logError } from '@/utils/logError';

const SAVE_DELAY_MS = 600;
const RETRY_DELAY_MS = 3000;
// Firestore refuses a document past 1 MiB; this leaves room for the fields the editor doesn't write.
const DOC_LIMIT_BYTES = 1_000_000;
// A retry can't fix these, so the editor stops and says why.
const REFUSED_CODES = new Set([
  'permission-denied',
  'unauthenticated',
  'invalid-argument',
  'failed-precondition',
]);

/** Fields the page writes; status, the picture and the creator are written elsewhere and never overwritten here. */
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

/** The editor's own fields; one missing from the Sketch is removed, as a merge would. */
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

/** True when the Sketch's editor fields would pass the document size limit. */
export const isOverDocLimit = (s: Sketch): boolean =>
  utf8Bytes(JSON.stringify(toStored(s))) > DOC_LIMIT_BYTES;

const isNotFound = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  'code' in err &&
  err.code === 'not-found';

/** Fields other writers own, copied from the server into the open Sketch. */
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
  'saved' | 'saving' | 'error' | 'too-big' | 'refused' | 'newer';
/** `stale`: someone else saved the Sketch where this editor can't follow (the canvas in a Claude chat). */
export type LoadState =
  'loading' | 'ready' | 'missing' | 'deleted' | 'stale' | 'error';

export interface SketchSnapshot {
  /** Null when no Sketch has this id. */
  sketch: Sketch | null;
  fromCache: boolean;
  hasPendingWrites: boolean;
}

/** gone: the Sketch was deleted; stale: a newer save exists that this editor can't load; refused: too large to save there. */
export type SketchWriteResult = 'saved' | 'gone' | 'stale' | 'refused';

/** Where an open Sketch is read and saved: Firestore here, the connector in a Claude chat. */
export interface SketchStore {
  subscribe: (
    id: string,
    next: (snap: SketchSnapshot) => void,
    fail: (err: unknown) => void
  ) => () => void;
  /** Throws when the save may work on a retry. */
  write: (s: Sketch) => Promise<SketchWriteResult>;
}

export const firestoreSketchStore: SketchStore = {
  subscribe: (id, next, fail) =>
    onSnapshot(
      doc(db, SKETCHES_COLLECTION, id),
      (snap) =>
        next({
          sketch: snap.exists()
            ? tidyUnpackedFrames(
                fitWidgetFrames(parseSketch(snap.id, snap.data())),
                piecesFingerprint
              )
            : null,
          fromCache: snap.metadata.fromCache,
          hasPendingWrites: snap.metadata.hasPendingWrites,
        }),
      fail
    ),
  write: async (s) => {
    try {
      // updateDoc, never setDoc: a save must fail on a deleted Sketch instead of recreating it.
      await updateDoc(doc(db, SKETCHES_COLLECTION, s.id), editorUpdate(s));
      return 'saved';
    } catch (err) {
      if (isNotFound(err)) return 'gone';
      throw err;
    }
  },
};

/** Firestore refuses undefined fields; a JSON round trip drops them. */
export const toStored = (s: Sketch): Record<string, unknown> => {
  const { id: _id, ...rest } = s;
  const out = { ...rest, pieces: capPictures(rest.pieces) };
  const text = JSON.stringify(out);
  // Change lists are the first thing a full Sketch gives up.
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
  /** One undoable edit. */
  commit: (fn: (s: Sketch) => Sketch) => void;
  /** Start of a drag or resize: later previews collapse into one undo step. */
  beginGesture: () => void;
  preview: (fn: (s: Sketch) => Sketch) => void;
  endGesture: () => void;
  undo: () => void;
  redo: () => void;
  /** Saves pending edits now; false when they couldn't be saved. */
  saveNow: () => Promise<boolean>;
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
  // Set once another admin deletes the Sketch, so no save brings it back.
  const gone = useRef(false);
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

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const s = present.current;
    if (!s || !dirty.current || gone.current) return;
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
    let write: Promise<SketchWriteResult> | null = null;
    try {
      write = store.write(stamped);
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
      if (!dirty.current) setSave('saved');
    } catch (err) {
      dirty.current = true;
      const code = errorCode(err);
      const tooBig =
        code === 'invalid-argument' &&
        err instanceof Error &&
        /size|too large|exceed|bytes/i.test(err.message);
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
  }, [markGone, markStale, store]);

  useEffect(() => {
    if (save !== 'error') return;
    const retry = setTimeout(() => void flush(), RETRY_DELAY_MS);
    return () => clearTimeout(retry);
  }, [save, flush]);

  const schedule = useCallback(() => {
    dirty.current = true;
    setSave('saving');
    if (timer.current) clearTimeout(timer.current);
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
        const busy =
          snap.hasPendingWrites || dirty.current || !!gestureBase.current;
        const ownEcho =
          !!mine &&
          remote.updatedAt === mine.updatedAt &&
          remote.updatedBy.uid === mine.updatedBy.uid;
        if (mine && (busy || ownEcho)) {
          const merged = withServerFields(mine, remote);
          present.current = merged;
          setSketch(merged);
          setLoad('ready');
          return;
        }
        // Another admin's edit replaces ours; undo history would rewind past it.
        if (mine) {
          past.current = [];
          future.current = [];
          syncHist();
        }
        present.current = remote;
        setSketch(remote);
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
  }, [sketchId, flush, markGone, store]);

  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!dirty.current) return;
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

  const endGesture = useCallback(() => {
    const base = gestureBase.current;
    gestureBase.current = null;
    if (!base || base === present.current) return;
    pushPast(base);
    future.current = [];
    syncHist();
    schedule();
  }, [schedule]);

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
  };
}
