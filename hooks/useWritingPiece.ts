import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  doc,
  onSnapshot,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import type { WritingPeerMark, WritingResponse } from '@/types';
import { editorPlainText } from '@/hooks/useInputSignals';
import { countWords } from '@/utils/wordCount';
import { getDocOnServer } from '@/utils/getDocOnServer';
import { logError } from '@/utils/logError';
import { getServerNow } from '@/utils/serverTime';
import {
  InsideClipboard,
  insertKind,
  type InsertKind,
} from '@/utils/writingClipboard';
import {
  addUnsent,
  clearDeviceCopy,
  copyLogFits,
  decideDeviceCopy,
  readDeviceCopy,
  readUnsent,
  removeUnsent,
  writeDeviceCopy,
  type UnsentReason,
} from '@/utils/writingDeviceCopy';
import { WritingRecorder, openChunkFromLogs } from '@/utils/writingRecorder';
import { applyPeerEditToEditor } from '@/utils/writingPeerText';
import {
  deriveWritingStatus,
  isWritingUnlocked,
  timedTurnInDue,
} from '@/utils/writingResponseState';
import {
  DictationTracker,
  LOG_EVERY_MS,
  insertApproved,
  isLogDue,
  refusedSaveAction,
  saveDelayMs,
  saveKeyOf,
  turnInFlush,
} from '@/utils/writingSaveFlow';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

const SESSIONS = 'writing_assignment_sessions';
const SLOW_SAVE_MS = 4_000;
const COPY_DEBOUNCE_MS = 400;
const PENDING_KIND_MS = 1_000;
const LEAVE_WAIT_MS = 2_500;

export type WritingNotice =
  | 'paste-blocked'
  | 'not-saved'
  | 'open-failed'
  | 'turn-in-failed'
  | 'too-short'
  | 'too-long'
  | 'too-large'
  | 'paused'
  | 'closed'
  | 'take-back-feedback'
  | 'take-back-past-due'
  | 'take-back-failed';

export interface UnsentWriting {
  html: string;
  savedAt: number;
  reason?: UnsentReason;
  stored: boolean;
}

const newTabId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const safeStorage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};

const reasonOf = (err: unknown): string | null => {
  const details = (err as { details?: unknown } | null)?.details;
  const reason = (details as { reason?: unknown } | null)?.reason;
  return typeof reason === 'string' ? reason : null;
};

interface OpenResult {
  logChunk: number;
  logs: string[];
}

const codeOf = (err: unknown): string => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : '';
};

const editableIn = (root: HTMLElement | null): HTMLElement | null =>
  root?.querySelector<HTMLElement>('[contenteditable="true"]') ?? null;

const unsentReasonOf = (
  server: Pick<WritingResponse, 'status' | 'turnedInBy'> | null,
  closed: boolean
): UnsentReason => {
  if (closed) return 'closed';
  if (!server || isWritingUnlocked(deriveWritingStatus(server))) return 'moved';
  return server.turnedInBy === 'timer' ? 'time-up' : 'submitted';
};

export function useWritingPiece(args: {
  sessionId: string;
  studentUid: string | null;
  allowPaste: boolean;
  closed: boolean;
  isPaused?: (responseClassId: string | null) => boolean;
}) {
  const { sessionId, studentUid, allowPaste, closed, isPaused } = args;
  const [myTabId] = useState(newTabId);
  const [response, setResponse] = useState<WritingResponse | null | undefined>(
    undefined
  );
  const paused = isPaused?.(response?.classId ?? null) ?? false;
  const [holding, setHolding] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [everClaimed, setEverClaimed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [slow, setSlow] = useState(false);
  const [refused, setRefused] = useState(false);
  const [copyOk, setCopyOk] = useState(true);
  const online = useOnlineStatus();
  const [unsent, setUnsent] = useState<UnsentWriting[]>(() =>
    studentUid
      ? readUnsent(safeStorage(), studentUid, sessionId).map((u) => ({
          ...u,
          stored: true,
        }))
      : []
  );
  const [notice, setNotice] = useState<WritingNotice | null>(null);
  const [busy, setBusy] = useState<'turn-in' | 'take-back' | null>(null);
  const [turningIn, setTurningIn] = useState(false);
  const [timeUp, setTimeUp] = useState(false);
  const [html, setHtml] = useState('');
  const [seed, setSeed] = useState({ key: 0, html: '' });

  const holdingRef = useRef(false);
  const watchedUntilRef = useRef(0);
  const recorderRef = useRef<WritingRecorder | null>(null);
  const htmlRef = useRef('');
  const savedHtmlRef = useRef('');
  const confirmedRef = useRef(0);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const lastLogAtRef = useRef(0);
  const startingRef = useRef(false);
  const primeRef = useRef<string | null>(null);
  const pendingKindRef = useRef<{ kind: InsertKind; at: number } | null>(null);
  const approvedAtRef = useRef<number | null>(null);
  const clipboardRef = useRef(new InsideClipboard());
  const dictationRef = useRef(new DictationTracker());
  const editorRootRef = useRef<HTMLElement | null>(null);
  const peerApplyingRef = useRef(false);
  const allowPasteRef = useRef(allowPaste);
  const closedRef = useRef(closed);
  useLayoutEffect(() => {
    allowPasteRef.current = allowPaste;
    closedRef.current = closed;
  });

  const responseRef = useMemo(
    () =>
      studentUid ? doc(db, SESSIONS, sessionId, 'responses', studentUid) : null,
    [sessionId, studentUid]
  );
  const chunkRef = useCallback(
    (n: number) =>
      doc(
        db,
        SESSIONS,
        sessionId,
        'responses',
        studentUid ?? '_',
        'log',
        String(n)
      ),
    [sessionId, studentUid]
  );

  const putUnsent = useCallback(
    (text: string, reason: UnsentReason) => {
      if (!studentUid || countWords(text) === 0) return;
      const entry = { html: text, savedAt: Date.now(), reason };
      const stored = addUnsent(safeStorage(), studentUid, sessionId, entry);
      setUnsent((prev) => [
        ...prev.filter((u) => u.html !== text),
        { ...entry, stored },
      ]);
    },
    [studentUid, sessionId]
  );

  const clearMyCopy = useCallback(() => {
    if (!studentUid) return;
    const storage = safeStorage();
    if (readDeviceCopy(storage, studentUid, sessionId)?.tabId === myTabId)
      clearDeviceCopy(storage, studentUid, sessionId);
  }, [studentUid, sessionId, myTabId]);

  const letGo = useCallback(
    (serverHtml: string | null, reason: UnsentReason) => {
      if (!holdingRef.current) return;
      const text = htmlRef.current;
      if (text !== savedHtmlRef.current && text !== serverHtml)
        putUnsent(text, reason);
      clearMyCopy();
      holdingRef.current = false;
      setHolding(false);
    },
    [putUnsent, clearMyCopy]
  );

  const onServer = useEffectEvent((r: WritingResponse | null) => {
    setResponse(r);
    if (r && isNum(r.logPurgedAt)) recorderRef.current?.stopLog(r.logPurgedAt);
    watchedUntilRef.current = r?.liveView?.until ?? 0;
    if (!r || !holdingRef.current) return;
    if (r.tabId === myTabId && isWritingUnlocked(deriveWritingStatus(r)))
      return;
    letGo(r.html ?? '', unsentReasonOf(r, closed));
  });
  useEffect(() => {
    if (!studentUid) return;
    return onSnapshot(
      doc(db, SESSIONS, sessionId, 'responses', studentUid),
      (snap) =>
        onServer(snap.exists() ? (snap.data() as WritingResponse) : null),
      (err) => logError('useWritingPiece.response', err)
    );
  }, [sessionId, studentUid]);

  const storeCopy = useCallback(
    (text?: string): boolean => {
      const rec = recorderRef.current;
      if (!studentUid || !rec || !holdingRef.current) return true;
      const body = text ?? htmlRef.current;
      const now = Date.now();
      const open = rec.openChunk;
      const ok = writeDeviceCopy(safeStorage(), studentUid, sessionId, {
        v: 1,
        tabId: myTabId,
        html: body,
        summary: rec.summary(countWords(body), now),
        logChunk: open.index,
        log: open.log,
        baseSaveCount: confirmedRef.current,
        savedAt: now,
      });
      setCopyOk(ok);
      return ok;
    },
    [studentUid, sessionId, myTabId]
  );

  const commitOnce = useCallback(
    async (forceLog: boolean): Promise<void> => {
      const rec = recorderRef.current;
      if (!responseRef || !rec) return;
      const htmlNow = htmlRef.current;
      const now = Date.now();
      const logDue = isLogDue({
        logDirty: rec.logDirty,
        closing: rec.nextClosing !== null,
        force: forceLog,
        now,
        lastLogAt: lastLogAtRef.current,
        logBytes: rec.logBytes,
      });
      if (htmlNow === savedHtmlRef.current && !logDue) return;
      storeCopy(htmlNow);
      const next = confirmedRef.current + 1;
      const version = rec.logVersion;
      const update: Record<string, unknown> = {
        html: htmlNow,
        summary: rec.summary(countWords(htmlNow), now),
        saveCount: next,
        saveKey: saveKeyOf(myTabId, next),
        tabId: myTabId,
      };
      const batch = writeBatch(db);
      const closing = logDue ? rec.nextClosing : null;
      if (closing) {
        batch.set(chunkRef(closing.index), {
          log: closing.log,
          closed: true,
          updatedAt: now,
        });
        update.logChunk = closing.index + 1;
      } else if (logDue) {
        const open = rec.openChunk;
        batch.set(chunkRef(open.index), {
          log: open.log,
          closed: false,
          updatedAt: now,
        });
      }
      batch.update(responseRef, update);
      await batch.commit();
      confirmedRef.current = next;
      savedHtmlRef.current = htmlNow;
      if (closing) rec.confirmClosed(closing.index);
      else if (logDue) {
        rec.markLogSaved(version);
        lastLogAtRef.current = now;
      }
    },
    [responseRef, myTabId, chunkRef, storeCopy]
  );

  const resync = useCallback(async (): Promise<boolean> => {
    if (!responseRef) return false;
    let server: WritingResponse | null;
    try {
      const snap = await getDocOnServer(responseRef);
      server = snap.exists() ? (snap.data() as WritingResponse) : null;
    } catch (err) {
      logError('useWritingPiece.resync', err);
      return false;
    }
    const action = refusedSaveAction(
      server
        ? {
            tabId: server.tabId,
            status: deriveWritingStatus(server),
            saveCount:
              typeof server.saveCount === 'number' ? server.saveCount : 0,
          }
        : null,
      myTabId,
      closedRef.current
    );
    if (action === 'retry' && server) {
      confirmedRef.current =
        typeof server.saveCount === 'number' ? server.saveCount : 0;
      return true;
    }
    letGo(server?.html ?? null, unsentReasonOf(server, closedRef.current));
    return false;
  }, [responseRef, myTabId, letGo]);

  const runSave = useCallback(
    async (force: boolean): Promise<boolean> => {
      let retried = false;
      for (let i = 0; i < 12; i += 1) {
        if (inFlightRef.current) {
          await inFlightRef.current.catch(() => undefined);
          continue;
        }
        if (!holdingRef.current) return false;
        const logDirty = recorderRef.current?.logDirty ?? false;
        if (htmlRef.current === savedHtmlRef.current && !logDirty) break;
        const slowTimer = window.setTimeout(() => setSlow(true), SLOW_SAVE_MS);
        const p = commitOnce(force);
        inFlightRef.current = p;
        let failure: unknown = null;
        try {
          await p;
          setRefused(false);
        } catch (err) {
          failure = err;
        } finally {
          inFlightRef.current = null;
          window.clearTimeout(slowTimer);
          setSlow(false);
        }
        if (failure) {
          logError('useWritingPiece.save', failure);
          if (codeOf(failure) === 'permission-denied' && !retried) {
            retried = true;
            if (await resync()) continue;
          }
          setRefused(true);
          return false;
        }
        if (!force) break;
      }
      const textClean = htmlRef.current === savedHtmlRef.current;
      setDirty(!textClean);
      const clean = textClean && !(recorderRef.current?.logDirty ?? false);
      if (clean) clearMyCopy();
      return force ? clean : textClean;
    },
    [commitOnce, resync, clearMyCopy]
  );

  const closeOut = useEffectEvent(async () => {
    await runSave(true).catch(() => false);
    letGo(null, 'closed');
  });
  useEffect(() => {
    if (!closed || !holding) return;
    const id = window.setTimeout(() => void closeOut(), 0);
    return () => window.clearTimeout(id);
  }, [closed, holding]);

  const flushOnPause = useEffectEvent(() => void runSave(paused));
  useEffect(() => {
    if (!holding) return;
    const id = window.setTimeout(flushOnPause, 0);
    return () => window.clearTimeout(id);
  }, [paused, holding]);

  const start = useCallback(async () => {
    if (!studentUid || !responseRef || startingRef.current) return;
    startingRef.current = true;
    setClaiming(true);
    setNotice(null);
    const storage = safeStorage();
    try {
      const opened = (
        await httpsCallable<{ sessionId: string; tabId: string }, OpenResult>(
          functions,
          'openWritingV1'
        )({ sessionId, tabId: myTabId })
      ).data;
      const snap = await getDocOnServer(responseRef);
      if (!snap.exists()) throw new Error('response missing after open');
      const s = snap.data() as WritingResponse;
      const status = deriveWritingStatus(s);
      const serverCount = typeof s.saveCount === 'number' ? s.saveCount : 0;
      const copy = readDeviceCopy(storage, studentUid, sessionId);
      const decision = decideDeviceCopy(
        copy,
        { tabId: s.tabId, status, html: s.html ?? '', saveCount: serverCount },
        closedRef.current
      );
      setUnsent((prev) => prev.filter((u) => u.stored));
      if (decision === 'landed')
        clearDeviceCopy(storage, studentUid, sessionId);
      if (decision === 'unsent' && copy) {
        putUnsent(copy.html, unsentReasonOf(s, closedRef.current));
        clearDeviceCopy(storage, studentUid, sessionId);
      }
      if (!isWritingUnlocked(status) || closedRef.current) return;
      if (isNum(s.deadlineAt) && timedTurnInDue(getServerNow(), s.deadlineAt)) {
        if (decision === 'send' && copy) {
          putUnsent(copy.html, 'time-up');
          clearDeviceCopy(storage, studentUid, sessionId);
        }
        setTimeUp(true);
        return;
      }
      const logChunk = typeof s.logChunk === 'number' ? s.logChunk : 0;
      const fromServer = openChunkFromLogs(opened.logs);
      if (fromServer.chunk !== logChunk)
        throw new Error('log chunk moved during open');
      const send = decision === 'send' && copy ? copy : null;
      const fromCopy =
        send && !isNum(s.logPurgedAt) && copyLogFits(send, logChunk)
          ? send
          : null;
      const rec = new WritingRecorder({
        log: fromCopy ? fromCopy.log : fromServer.log,
        startText: fromServer.startText,
        chunk: logChunk,
        base: send ? send.summary : s.summary,
      });
      if (isNum(s.logPurgedAt)) rec.stopLog(s.logPurgedAt);
      const htmlStart = send ? send.html : (s.html ?? '');
      const saveCount = serverCount + 1;
      const now = Date.now();
      const batch = writeBatch(db);
      batch.update(responseRef, {
        tabId: myTabId,
        tabAt: serverTimestamp(),
        saveCount,
        saveKey: saveKeyOf(myTabId, saveCount),
        ...(send
          ? {
              html: htmlStart,
              summary: rec.summary(countWords(htmlStart), now),
            }
          : {}),
      });
      if (fromCopy)
        batch.set(chunkRef(logChunk), {
          log: fromCopy.log,
          closed: false,
          updatedAt: now,
        });
      await batch.commit();
      if (send) clearDeviceCopy(storage, studentUid, sessionId);
      confirmedRef.current = saveCount;
      recorderRef.current = rec;
      rec.markLogSaved(rec.logVersion);
      lastLogAtRef.current = now;
      htmlRef.current = htmlStart;
      savedHtmlRef.current = htmlStart;
      primeRef.current = null;
      holdingRef.current = true;
      setHtml(htmlStart);
      setSeed((prev) => ({ key: prev.key + 1, html: htmlStart }));
      setDirty(false);
      setRefused(false);
      setCopyOk(true);
      setHolding(true);
      setEverClaimed(true);
    } catch (err) {
      logError('useWritingPiece.start', err);
      const isClosed =
        codeOf(err).endsWith('failed-precondition') &&
        reasonOf(err) !== 'paused';
      setNotice(isClosed ? 'closed' : 'open-failed');
      const copy = readDeviceCopy(storage, studentUid, sessionId);
      if (copy && countWords(copy.html) > 0) {
        if (isClosed) {
          putUnsent(copy.html, 'closed');
          clearDeviceCopy(storage, studentUid, sessionId);
        } else
          setUnsent((prev) =>
            prev.some((u) => u.html === copy.html)
              ? prev
              : [
                  ...prev,
                  { html: copy.html, savedAt: copy.savedAt, stored: false },
                ]
          );
      }
    } finally {
      startingRef.current = false;
      setClaiming(false);
    }
  }, [studentUid, sessionId, responseRef, myTabId, chunkRef, putUnsent]);

  const status = response ? deriveWritingStatus(response) : null;
  const lost = everClaimed && !!response && response.tabId !== myTabId;
  const wantsStart =
    !!response &&
    status !== null &&
    isWritingUnlocked(status) &&
    !closed &&
    !paused &&
    !holding &&
    !claiming &&
    !lost &&
    !timeUp &&
    notice !== 'open-failed' &&
    notice !== 'closed';
  const autoStart = useEffectEvent(() => void start());
  useEffect(() => {
    if (!wantsStart) return;
    const id = window.setTimeout(autoStart, 0);
    return () => window.clearTimeout(id);
  }, [wantsStart]);

  const deadlineAt =
    response &&
    status !== null &&
    isWritingUnlocked(status) &&
    isNum(response.deadlineAt)
      ? response.deadlineAt
      : null;
  const timedTries = useRef(0);
  const [timedRetry, setTimedRetry] = useState(0);
  const timedTurnIn = useEffectEvent(async () => {
    setTimeUp(true);
    setTurningIn(true);
    try {
      const held = holdingRef.current;
      const flush = held
        ? turnInFlush({
            html: htmlRef.current,
            savedHtml: savedHtmlRef.current,
            confirmed: confirmedRef.current,
          })
        : null;
      const summary = flush
        ? recorderRef.current?.summary(countWords(flush.html), Date.now())
        : undefined;
      await httpsCallable(
        functions,
        'turnInTimedWritingV1'
      )({
        sessionId,
        ...(flush
          ? {
              tabId: myTabId,
              html: flush.html,
              saveCount: flush.saveCount,
              ...(summary ? { summary } : {}),
            }
          : {}),
      });
    } catch (err) {
      logError('useWritingPiece.timedTurnIn', err);
      timedTries.current += 1;
      if (timedTries.current < 6)
        window.setTimeout(() => setTimedRetry((n) => n + 1), 5_000);
    } finally {
      setTurningIn(false);
    }
  });
  useEffect(() => {
    if (deadlineAt === null || !studentUid) return;
    const wait = Math.max(0, deadlineAt - getServerNow());
    const id = window.setTimeout(() => void timedTurnIn(), wait);
    return () => window.clearTimeout(id);
  }, [deadlineAt, studentUid, timedRetry]);

  const saveTimer = useRef<{ idle: number | null; firstAt: number | null }>({
    idle: null,
    firstAt: null,
  });
  const copyTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!holding) return;
    const tick = window.setInterval(() => void runSave(false), LOG_EVERY_MS);
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return;
      storeCopy();
      void runSave(false);
    };
    const onPageHide = () => {
      storeCopy();
      void runSave(false);
    };
    const onOnline = () => void runSave(false);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('online', onOnline);
    const timers = saveTimer.current;
    return () => {
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('online', onOnline);
      if (timers.idle !== null) window.clearTimeout(timers.idle);
      timers.idle = null;
      timers.firstAt = null;
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = null;
      storeCopy();
    };
  }, [holding, runSave, storeCopy]);

  const scheduleSave = useCallback(() => {
    const t = saveTimer.current;
    const now = Date.now();
    t.firstAt ??= now;
    if (t.idle !== null) window.clearTimeout(t.idle);
    const wait = saveDelayMs({
      firstAt: t.firstAt,
      now,
      watchedUntil: watchedUntilRef.current,
      serverNow: getServerNow(),
    });
    t.idle = window.setTimeout(() => {
      t.idle = null;
      t.firstAt = null;
      void runSave(false);
    }, wait);
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => {
      copyTimer.current = null;
      storeCopy();
    }, COPY_DEBOUNCE_MS);
  }, [runSave, storeCopy]);

  const onDictationInsert = useCallback((text: string, replacing = false) => {
    const el = editableIn(editorRootRef.current);
    const rec = recorderRef.current;
    if (!el || !rec || !holdingRef.current) return;
    const tracker = dictationRef.current;
    tracker.announce(text, editorPlainText(el), Date.now(), replacing);
    queueMicrotask(() => {
      const now = editableIn(editorRootRef.current);
      const edit = now ? tracker.settle(editorPlainText(now)) : null;
      if (!edit || !holdingRef.current) return;
      primeRef.current = null;
      rec.edit(
        edit.prev,
        edit.next,
        performance.now(),
        'dictated',
        Date.now(),
        edit.replacing
      );
    });
  }, []);

  const applyPeerEdit = useCallback(
    (
      mark: Pick<WritingPeerMark, 'start' | 'quote' | 'insert'>,
      dryRun = false
    ): boolean => {
      const el = editableIn(editorRootRef.current);
      const rec = recorderRef.current;
      if (!el || !rec || !holdingRef.current) return false;
      if (dryRun) return applyPeerEditToEditor(el, mark, true);
      const prev = editorPlainText(el);
      if (!applyPeerEditToEditor(el, mark)) return false;
      primeRef.current = null;
      rec.edit(
        prev,
        editorPlainText(el),
        performance.now(),
        'peer',
        Date.now()
      );
      peerApplyingRef.current = true;
      try {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      } finally {
        peerApplyingRef.current = false;
      }
      return true;
    },
    []
  );

  const onEditorChange = useCallback(
    (next: string) => {
      if (!holdingRef.current) return;
      const tracker = dictationRef.current;
      const el =
        tracker.landing || !tracker.active(Date.now())
          ? null
          : editableIn(editorRootRef.current);
      const rec = recorderRef.current;
      if (el && rec) {
        const text = editorPlainText(el);
        const replacing = tracker.replacing;
        if (tracker.claim(rec.text, text, Date.now()))
          rec.edit(
            rec.text,
            text,
            performance.now(),
            'dictated',
            Date.now(),
            replacing
          );
      }
      htmlRef.current = next;
      setHtml(next);
      setDirty(next !== savedHtmlRef.current);
      scheduleSave();
    },
    [scheduleSave]
  );

  const listeners = useRef<(() => void) | null>(null);
  const bindEditor = useCallback((root: HTMLElement | null) => {
    listeners.current?.();
    listeners.current = null;
    editorRootRef.current = root;
    if (!root) return;
    const host = (t: EventTarget | null): HTMLElement | null =>
      t instanceof HTMLElement && t.isContentEditable
        ? (t.closest<HTMLElement>('[contenteditable="true"]') ?? t)
        : null;
    const onBefore = (e: Event) => {
      const el = host(e.target);
      if (!el) return;
      const type = e instanceof InputEvent ? e.inputType : '';
      const now = Date.now();
      if (
        !dictationRef.current.active(now) &&
        !insertApproved(type, approvedAtRef.current, now)
      ) {
        e.preventDefault();
        setNotice('paste-blocked');
        return;
      }
      primeRef.current = editorPlainText(el);
    };
    const onInput = (e: Event) => {
      if (peerApplyingRef.current) return;
      const el = host(e.target);
      const rec = recorderRef.current;
      if (!el || !rec || !holdingRef.current) return;
      if (dictationRef.current.landing) return;
      const next = editorPlainText(el);
      const prev = primeRef.current ?? rec.text;
      primeRef.current = null;
      const replacing = dictationRef.current.replacing;
      if (dictationRef.current.claim(prev, next, Date.now())) {
        pendingKindRef.current = null;
        rec.edit(prev, next, e.timeStamp, 'dictated', Date.now(), replacing);
        return;
      }
      const pending = pendingKindRef.current;
      pendingKindRef.current = null;
      const type = e instanceof InputEvent ? e.inputType : '';
      const inserted =
        type === 'insertText' ||
        type === 'insertFromPaste' ||
        type === 'insertFromDrop';
      let kind: NonNullable<InsertKind> = 'typed';
      if (
        pending?.kind &&
        inserted &&
        Date.now() - pending.at < PENDING_KIND_MS
      )
        kind = pending.kind;
      rec.edit(prev, next, e.timeStamp, kind, Date.now());
    };
    root.addEventListener('beforeinput', onBefore, true);
    root.addEventListener('input', onInput, true);
    listeners.current = () => {
      root.removeEventListener('beforeinput', onBefore, true);
      root.removeEventListener('input', onInput, true);
    };
  }, []);

  const allowInsert = useCallback(
    (text: string, via: 'paste' | 'drop' | 'drag-inside'): boolean => {
      const kind: InsertKind =
        via === 'drag-inside'
          ? 'typed'
          : insertKind(
              clipboardRef.current.sourceOf(text),
              allowPasteRef.current
            );
      if (kind === null) {
        approvedAtRef.current = null;
        setNotice('paste-blocked');
        return false;
      }
      const now = Date.now();
      pendingKindRef.current = { kind, at: now };
      approvedAtRef.current = now;
      return true;
    },
    []
  );

  const onEditorCopy = useCallback((text: string) => {
    clipboardRef.current.noteCopy(text, 'inside');
  }, []);

  const onUnsentCopy = useCallback((text: string) => {
    clipboardRef.current.noteCopy(text, 'own-unsent');
  }, []);

  const recordAway = useCallback((ms: number) => {
    recorderRef.current?.away(ms);
  }, []);

  const dismissUnsent = useCallback(
    (savedAt: number) => {
      if (studentUid)
        removeUnsent(safeStorage(), studentUid, sessionId, savedAt);
      setUnsent((prev) => prev.filter((u) => u.savedAt !== savedAt));
    },
    [studentUid, sessionId]
  );

  const flushBeforeLeave = useCallback(async (): Promise<void> => {
    if (!holdingRef.current) return;
    storeCopy();
    let timer: number | undefined;
    await Promise.race([
      runSave(false).catch(() => false),
      new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, LEAVE_WAIT_MS);
      }),
    ]);
    window.clearTimeout(timer);
  }, [runSave, storeCopy]);

  const turnIn = useCallback(async () => {
    setBusy('turn-in');
    setTurningIn(true);
    setNotice(null);
    try {
      await runSave(true);
      if (!navigator.onLine) {
        setNotice('not-saved');
        return;
      }
      const flush = turnInFlush({
        html: htmlRef.current,
        savedHtml: savedHtmlRef.current,
        confirmed: confirmedRef.current,
      });
      const summary = recorderRef.current?.summary(
        countWords(flush.html),
        Date.now()
      );
      await httpsCallable(
        functions,
        'turnInWritingV1'
      )({
        sessionId,
        tabId: myTabId,
        html: flush.html,
        saveCount: flush.saveCount,
        ...(summary ? { summary } : {}),
      });
      savedHtmlRef.current = flush.html;
      confirmedRef.current = flush.saveCount;
      setDirty(false);
      clearMyCopy();
    } catch (err) {
      const reason = reasonOf(err);
      setNotice(
        reason === 'too-short' ||
          reason === 'too-long' ||
          reason === 'too-large' ||
          reason === 'paused' ||
          reason === 'closed'
          ? reason
          : codeOf(err).endsWith('invalid-argument')
            ? 'too-large'
            : 'turn-in-failed'
      );
      logError('useWritingPiece.turnIn', err);
    } finally {
      setTurningIn(false);
      setBusy(null);
    }
  }, [runSave, sessionId, myTabId, clearMyCopy]);

  const takeBack = useCallback(async () => {
    setBusy('take-back');
    setNotice(null);
    try {
      await httpsCallable(functions, 'takeBackWritingV1')({ sessionId });
    } catch (err) {
      const reason = reasonOf(err);
      setNotice(
        reason === 'feedback'
          ? 'take-back-feedback'
          : reason === 'past-due'
            ? 'take-back-past-due'
            : reason === 'closed'
              ? 'closed'
              : 'take-back-failed'
      );
    } finally {
      setBusy(null);
    }
  }, [sessionId]);

  return {
    myTabId,
    response,
    paused,
    timeUp,
    deadlineAt,
    holding,
    claiming: claiming || wantsStart,
    dirty,
    slow,
    refused,
    copyOk,
    turningIn,
    online,
    unsent,
    notice,
    busy,
    html,
    seed,
    start,
    turnIn,
    takeBack,
    dismissUnsent,
    flushBeforeLeave,
    clearNotice: () => setNotice(null),
    onEditorChange,
    onDictationInsert,
    applyPeerEdit,
    bindEditor,
    allowInsert,
    onEditorCopy,
    onUnsentCopy,
    recordAway,
  };
}
