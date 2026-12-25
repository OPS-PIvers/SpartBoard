import { Button } from '@/components/common/Button';
import { useMiniAppHtml } from '@/hooks/useMiniAppHtml';
import { MiniAppHtmlGate } from '@/components/miniApp/MiniAppHtmlGate';
import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  useReducer,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { AlertCircle, CheckCircle2, Box, RefreshCw, Flag } from 'lucide-react';
import { auth, db, functions } from '@/config/firebase';
import { AssignmentExcludedNotice } from '@/components/student/AssignmentExcludedNotice';
import { logError } from '@/utils/logError';
import { useStudentAuthBootstrap } from '@/hooks/useStudentAuthBootstrap';
import { usePeriodGate } from '@/hooks/usePeriodGate';
import { isForeignPointer } from '@/utils/pointerOwnership';
import {
  MiniAppSession,
  MiniAppSubmission,
  PublishedMiniAppResult,
  StudentAssignmentPointer,
} from '@/types';
import { useSeatedPeriodContent } from '@/hooks/useSeatedPeriodContent';
import { useStudentWindow } from '@/hooks/useStudentWindow';
import { useStaffAudienceGate } from '@/components/student/useStaffAudienceGate';
import {
  isStaffAudience,
  readStaffIdentity,
  staffResponseFields,
} from '@/utils/staffAudience';
import { hasPeriodAccess, studentPeriodKeys } from '@/utils/periodAccess';
import {
  MA_CONTENT_DOC,
  mergeMiniAppSessionContent,
  type MiniAppSessionContent,
} from '@/utils/miniAppSessionContent';
import {
  StudentPeriodLockedScreen,
  StudentPeriodPicker,
} from '@/components/student/StudentPeriodScreens';
import { periodLockState } from '@/components/student/periodLockState';
import { StudentPeriodPausedOverlay } from '@/components/student/StudentPeriodPausedOverlay';
import { MiniAppPublishedResults } from './MiniAppPublishedResults';
import {
  MSG_BLOCK_CONTEXT_MENU,
  MSG_INIT,
  MSG_LEGACY_RESULT,
  MSG_SUBMIT,
  MSG_SUBMIT_RESULT,
  injectContextMenuGuard,
  injectMiniAppHelper,
  injectStorageShim,
  type MiniAppInitPayload,
} from '@/utils/miniAppHelper';
import { isStudentFacingPath } from '@/config/studentContextMenu';
import {
  readOwnMiniAppSubmission,
  readPublishedMiniAppOverride,
  readPublishedMiniAppResult,
  submitErrorCode,
  submitMiniAppResult,
} from '@/utils/miniAppResults';
import {
  initialMiniAppView,
  miniAppViewReducer,
  sessionLoadReducer,
  type SubmissionStatus,
  type SubmitRequest,
} from './miniAppViewState';
import { Spinner } from '@/components/common/Spinner';
import { PageLoader } from '@/components/common/PageLoader';
import { BackToModuleLink } from '@/components/student/BackToModuleLink';
const BACK_TO_MODULE_CLASS =
  'inline-flex items-center gap-2 rounded-xl bg-brand-blue-primary px-4 py-2 text-sm font-semibold text-white shadow-lg transition-colors hover:bg-brand-blue-dark';

const SESSIONS_COLLECTION = 'mini_app_sessions';

export const MiniAppStudentApp: React.FC = () => {
  const { ready: authReady, failed: authFailed } = useStudentAuthBootstrap({
    label: 'MiniAppStudentApp',
  });

  if (!authReady) {
    return <FullPageLoader message="Loading…" />;
  }

  if (authFailed) {
    return (
      <ErrorScreen message="Unable to connect. Please refresh and try again." />
    );
  }

  return <SessionLoader />;
};

const SessionLoader: React.FC = () => {
  const sessionId = window.location.pathname.replace(/^\/miniapp\/?/, '');

  const [load, dispatchLoad] = useReducer(sessionLoadReducer, {
    kind: 'loading',
  });

  const isInvalidId = !sessionId || sessionId.includes('/');
  const staffGate = useStaffAudienceGate(
    load.kind === 'loaded' && isStaffAudience(load.session)
  );

  useEffect(() => {
    if (isInvalidId) return;

    const unsub = onSnapshot(
      doc(db, SESSIONS_COLLECTION, sessionId),
      (snap) => {
        dispatchLoad({
          type: 'snapshot',
          session: snap.exists() ? (snap.data() as MiniAppSession) : null,
        });
      },
      (err) => {
        console.error('[MiniAppStudentApp] Session load error:', err);
        dispatchLoad({ type: 'listenerError' });
      }
    );

    return () => unsub();
  }, [sessionId, isInvalidId]);

  if (isInvalidId) {
    return (
      <ErrorScreen message="Invalid activity link. Please ask your teacher for the correct URL." />
    );
  }

  if (load.kind === 'loading') {
    return <FullPageLoader message="Loading activity…" />;
  }

  if (load.kind === 'notFound') {
    return (
      <ErrorScreen message="Activity not found. Please check the link and try again." />
    );
  }

  const { session } = load;
  if (staffGate.screen) return staffGate.screen;

  if (session.status === 'ended') {
    return isPublished(session) || mayHaveOwnResults(session) ? (
      <EndedWithResults session={session} />
    ) : (
      <EndedScreen appTitle={session.appTitle} />
    );
  }

  if (hasPeriodAccess(session) && session.mode !== 'view-only') {
    return <PeriodGatedAppViewer session={session} />;
  }

  return <AppViewer session={session} />;
};

const isPublished = (session: MiniAppSession): boolean =>
  typeof session.scoreVisibility === 'string' &&
  session.scoreVisibility !== 'none' &&
  typeof session.scorePublishedAt === 'number';

const mayHaveOwnResults = (session: MiniAppSession): boolean =>
  session.resultsVersion === 2 &&
  session.mode !== 'view-only' &&
  session.studentResultsShown === true;

const EndedWithResults: React.FC<{ session: MiniAppSession }> = ({
  session,
}) => {
  const [state, setState] = useState<
    | { key: string; kind: 'loading' }
    | { key: string; kind: 'none' }
    | { key: string; kind: 'ready'; result: PublishedMiniAppResult }
  >({ key: '', kind: 'loading' });
  const loadKey = `${session.id}:${session.scoreVisibility}:${session.scorePublishedAt}:${session.studentResultsShown === true}`;
  const classPublished = isPublished(session);
  const ownPossible = mayHaveOwnResults(session);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const currentUser = auth.currentUser;
      if (!currentUser) return null;
      const token = await currentUser.getIdTokenResult();
      const docId =
        token.claims?.studentRole === true
          ? await getCachedPseudonym(session.id, currentUser.uid)
          : currentUser.uid;
      const own = ownPossible
        ? await readPublishedMiniAppOverride(session.id, docId)
        : null;
      if (own) return own;
      return classPublished
        ? readPublishedMiniAppResult(session.id, docId)
        : null;
    };
    load().then(
      (result) => {
        if (cancelled) return;
        setState(
          result
            ? { key: loadKey, kind: 'ready', result }
            : { key: loadKey, kind: 'none' }
        );
      },
      (err: unknown) => {
        logError('MiniAppStudentApp.publishedResults', err, {
          sessionId: session.id,
        });
        if (!cancelled) setState({ key: loadKey, kind: 'none' });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [session.id, loadKey, classPublished, ownPossible]);

  if (state.key !== loadKey || state.kind === 'loading')
    return <FullPageLoader message="Loading…" />;
  if (state.kind === 'none') return <EndedScreen appTitle={session.appTitle} />;
  return (
    <MiniAppPublishedResults
      appTitle={session.appTitle}
      result={state.result}
    />
  );
};

type SeatState =
  | { kind: 'claims' }
  | { kind: 'pick' }
  | { kind: 'seating' }
  | { kind: 'seated' }
  | { kind: 'error'; message: string };

const NOT_ASSIGNED =
  "You're not in a class this activity was assigned to. Ask your teacher.";

const PeriodGatedAppViewer: React.FC<{ session: MiniAppSession }> = ({
  session,
}) => {
  const uid = auth.currentUser?.uid ?? null;
  const { periodKeys, content, contentPending, takeSeat } =
    useSeatedPeriodContent<MiniAppSessionContent>({
      sessionCollection: SESSIONS_COLLECTION,
      sessionId: session.id,
      session,
      inContent: session.appInContent === true,
      contentDoc: MA_CONTENT_DOC,
      uid,
    });
  const [claims, setClaims] = useState<{
    studentRole: boolean;
    classIds: string[];
  } | null>(null);
  const [seat, setSeat] = useState<SeatState>({ kind: 'claims' });
  const [pickedLabel, setPickedLabel] = useState<string | null>(null);

  const seatIn = useCallback(
    async (keys: string[]) => {
      setSeat({ kind: 'seating' });
      try {
        const seated = await takeSeat(keys);
        setSeat(
          seated ? { kind: 'seated' } : { kind: 'error', message: NOT_ASSIGNED }
        );
      } catch (err) {
        logError('MiniAppStudentApp.seat', err, { sessionId: session.id });
        setSeat({
          kind: 'error',
          message: "Couldn't join your class. Please refresh and try again.",
        });
      }
    },
    [takeSeat, session.id]
  );

  const seatStarted = useRef(false);
  useEffect(() => {
    if (seatStarted.current) return;
    seatStarted.current = true;
    const load = async () => {
      let next = { studentRole: false, classIds: [] as string[] };
      try {
        const token = await auth.currentUser?.getIdTokenResult();
        const raw: unknown = token?.claims?.classIds;
        next = {
          studentRole: token?.claims?.studentRole === true,
          classIds: Array.isArray(raw)
            ? raw.filter((c): c is string => typeof c === 'string')
            : [],
        };
      } catch (err) {
        logError('MiniAppStudentApp.claims', err, { sessionId: session.id });
      }
      setClaims(next);
      if (!next.studentRole) {
        setSeat({ kind: 'pick' });
        return;
      }
      await seatIn(studentPeriodKeys(session, next.classIds));
    };
    void load();
  }, [session, seatIn]);

  const { now, canEnter, entered } = usePeriodGate({
    session,
    periodKeys,
    uid,
    readyToEnter: seat.kind === 'seated' && !contentPending,
  });

  if (claims && !claims.studentRole && session.accessMode === 'assessment') {
    return (
      <ErrorScreen message="This activity needs your school sign-in. Sign in with your school account to join." />
    );
  }
  if (seat.kind === 'error') return <ErrorScreen message={seat.message} />;
  if (seat.kind === 'pick' || (seat.kind === 'seating' && pickedLabel)) {
    return (
      <StudentPeriodPicker
        title={session.appTitle}
        periods={periodLabels(session)}
        pendingPeriod={seat.kind === 'seating' ? pickedLabel : null}
        onPick={(label) => {
          setPickedLabel(label);
          void seatIn(studentPeriodKeys(session, [], label));
        }}
      />
    );
  }
  if (seat.kind !== 'seated') {
    return <FullPageLoader message="Joining your class…" />;
  }
  if (!entered) {
    if (!canEnter) {
      return (
        <StudentPeriodLockedScreen
          title={session.appTitle}
          lock={periodLockState(session, periodKeys, now, uid)}
        />
      );
    }
    return <FullPageLoader message="Loading activity…" />;
  }
  return (
    <AppViewer
      session={mergeMiniAppSessionContent(session, content)}
      paused={!canEnter}
    />
  );
};

const periodLabels = (session: MiniAppSession): string[] =>
  [
    ...new Set(Object.values(session.periodAccess ?? {}).map((p) => p.label)),
  ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

let pseudonymCacheOwnerUid: string | null = null;
let pseudonymCache: Map<string, Promise<string>> = new Map();

function getCachedPseudonym(
  sessionId: string,
  pseudonymUid: string
): Promise<string> {
  if (pseudonymCacheOwnerUid !== pseudonymUid) {
    pseudonymCache = new Map();
    pseudonymCacheOwnerUid = pseudonymUid;
  }
  const cached = pseudonymCache.get(sessionId);
  if (cached) return cached;

  const callable = httpsCallable<
    { assignmentId: string },
    { pseudonym?: string }
  >(functions, 'getAssignmentPseudonymV1');

  const promise = callable({ assignmentId: sessionId }).then((res) => {
    const p = res.data?.pseudonym;
    if (typeof p !== 'string' || p.length === 0) {
      throw new Error('Pseudonym missing from callable response.');
    }
    return p;
  });

  pseudonymCache.set(sessionId, promise);
  promise.catch(() => {
    if (pseudonymCache.get(sessionId) === promise) {
      pseudonymCache.delete(sessionId);
    }
  });

  return promise;
}

async function staffFieldsFor(session: MiniAppSession, currentUser: User) {
  if (!isStaffAudience(session)) return {};
  return staffResponseFields(await readStaffIdentity(currentUser));
}

async function writeDoneMarker(session: MiniAppSession, currentUser: User) {
  const sessionId = session.id;
  const tokenResult = await currentUser.getIdTokenResult();
  const isStudentRole = tokenResult.claims?.studentRole === true;
  const docId = isStudentRole
    ? await getCachedPseudonym(sessionId, currentUser.uid)
    : currentUser.uid;
  const staff = await staffFieldsFor(session, currentUser);
  const completion: MiniAppSubmission = {
    submittedAt: Date.now(),
    studentUid: currentUser.uid,
    payload: { completed: true },
    ...staff,
  };
  await setDoc(
    doc(db, SESSIONS_COLLECTION, sessionId, 'submissions', docId),
    completion,
    {
      mergeFields: [
        'submittedAt',
        'studentUid',
        'payload.completed',
        ...Object.keys(staff),
      ],
    }
  );
}

const IDLE: SubmissionStatus = { kind: 'idle' };

export const AppViewer: React.FC<{
  session: MiniAppSession;
  paused?: boolean;
}> = ({ session, paused: periodPaused = false }) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const heldPayloadRef = useRef<{ payload: unknown } | null>(null);
  const [view, dispatch] = useReducer(miniAppViewReducer, initialMiniAppView);
  const active = view.kind === 'excluded' ? view.behind : view;
  const status: SubmissionStatus = active.kind === 'open' ? active.save : IDLE;
  const hasSubmitted = active.kind === 'open' ? active.submitted : true;
  const doneFailed = active.kind === 'open' && !!active.doneFailed;
  const isViewOnly = session.mode === 'view-only';
  const submissionsEnabled = !isViewOnly && session.submissionsEnabled === true;
  const isV2 =
    (session.resultsVersion === 2 || session.audience === 'staff') &&
    !isViewOnly;
  const [menuGuardInjected] = useState(() =>
    isStudentFacingPath(window.location.pathname)
  );
  const attemptLimit =
    typeof session.attemptLimit === 'number' ? session.attemptLimit : null;
  const attemptsLeft =
    attemptLimit === null
      ? null
      : Math.max(0, attemptLimit - active.attemptsUsed);
  const heldRequestRef = useRef<{
    payload: unknown;
    request: SubmitRequest;
  } | null>(null);
  const savingRef = useRef(false);
  const queuedPostRef = useRef<{ payload: unknown } | null>(null);

  const [authedUid, setAuthedUid] = useState<string | null>(
    auth.currentUser?.uid ?? null
  );
  useEffect(() => {
    return onAuthStateChanged(auth, (user) => setAuthedUid(user?.uid ?? null));
  }, []);

  const [timeMultiplier, setTimeMultiplier] = useState<
    number | 'unlimited' | undefined
  >(undefined);
  const [pointerWindow, setPointerWindow] = useState<
    { openAt?: number | null; closeAt?: number | null } | null | undefined
  >(undefined);
  useEffect(() => {
    let cancelled = false;
    const settle = (
      next: { openAt?: number | null; closeAt?: number | null } | null
    ) => {
      if (!cancelled) setPointerWindow(next);
    };
    const loadOverride = async () => {
      const currentUser = auth.currentUser;
      if (!currentUser) return;
      try {
        const tokenResult = await currentUser.getIdTokenResult();
        if (tokenResult.claims?.studentRole !== true) return settle(null);
        const pointerId = session.assignmentId ?? session.id;
        const snap = await getDoc(
          doc(db, 'student_assignments', currentUser.uid, 'items', pointerId)
        );
        if (cancelled) return;
        if (!snap.exists()) return settle(null);
        const pointer = snap.data() as StudentAssignmentPointer;
        if (
          isForeignPointer(pointer, {
            sessionId: session.id,
            teacherUid: session.teacherUid,
            kind: 'mini-app',
          })
        )
          return settle(null);
        settle({ openAt: pointer.openAt, closeAt: pointer.closeAt });
        dispatch({
          type: 'pointerLoaded',
          excluded: pointer.excluded === true,
        });
        const multiplier = pointer.override?.timeMultiplier;
        if (multiplier !== undefined) setTimeMultiplier(multiplier);
      } catch {
        settle(null);
      }
    };
    void loadOverride();
    return () => {
      cancelled = true;
    };
  }, [session.id, session.assignmentId, session.teacherUid, authedUid]);
  const studentWindow = useStudentWindow(
    isViewOnly ? null : session,
    pointerWindow ?? null
  );
  const windowHeld =
    pointerWindow !== undefined &&
    studentWindow.enforced &&
    studentWindow.state !== 'open';
  const pausedAlone =
    !isViewOnly &&
    !!authedUid &&
    typeof session.pausedStudents?.[authedUid] === 'number';
  const paused = periodPaused || windowHeld || pausedAlone;

  const wroteViewRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isViewOnly || !authedUid) return;
    if (wroteViewRef.current === session.id) return;
    wroteViewRef.current = session.id;
    const sessionId = session.id;
    void addDoc(collection(db, SESSIONS_COLLECTION, sessionId, 'views'), {
      viewedAt: serverTimestamp(),
    }).catch((err) => {
      logError('MiniAppStudentApp.viewLog', err, { sessionId });
    });
  }, [session.id, isViewOnly, authedUid]);

  const summaryHidden = session.summaryHidden === true;
  useEffect(() => {
    const checkExisting = async () => {
      const currentUser = auth.currentUser;
      if (!currentUser) return;
      try {
        const tokenResult = await currentUser.getIdTokenResult();
        const isStudentRole = tokenResult.claims?.studentRole === true;
        const docId = isStudentRole
          ? await getCachedPseudonym(session.id, currentUser.uid)
          : currentUser.uid;
        const own = await readOwnMiniAppSubmission(session.id, docId, {
          summaryHidden,
        });
        if (own) {
          const used = (own as Partial<MiniAppSubmission>).attemptCount;
          dispatch({
            type: 'existingFound',
            attemptCount: isV2 && typeof used === 'number' ? used : undefined,
            attemptLimit,
          });
        }
      } catch {
        // Doc doesn't exist yet or network error — leave hasSubmitted false.
      }
    };
    void checkExisting();
  }, [session.id, isV2, summaryHidden, attemptLimit]);

  const initPayload = useMemo<MiniAppInitPayload>(
    () =>
      isV2
        ? { submissionsEnabled, timeMultiplier, attemptsLeft }
        : { submissionsEnabled, timeMultiplier },
    [isV2, submissionsEnabled, timeMultiplier, attemptsLeft]
  );
  const handleIframeLoad = useCallback(() => {
    const target = iframeRef.current?.contentWindow;
    if (!target) return;
    if (menuGuardInjected) {
      target.postMessage({ type: MSG_BLOCK_CONTEXT_MENU, enabled: true }, '*');
    }
    target.postMessage({ type: MSG_INIT, payload: initPayload }, '*');
  }, [initPayload, menuGuardInjected]);

  useEffect(() => {
    const target = iframeRef.current?.contentWindow;
    if (!target) return;
    target.postMessage({ type: MSG_INIT, payload: initPayload }, '*');
  }, [initPayload]);

  const writeSubmission = useCallback(
    async (payload: unknown) => {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        console.warn('[MiniAppStudentApp] No auth user; skipping submission.');
        dispatch({ type: 'saveFailed', payload });
        return;
      }

      dispatch({ type: 'saveStarted' });
      try {
        const tokenResult = await currentUser.getIdTokenResult();
        const isStudentRole = tokenResult.claims?.studentRole === true;

        const docId = isStudentRole
          ? await getCachedPseudonym(session.id, currentUser.uid)
          : currentUser.uid;

        const normalisedPayload =
          payload !== null &&
          typeof payload === 'object' &&
          !Array.isArray(payload)
            ? (payload as Record<string, unknown>)
            : { value: payload };

        const submission: MiniAppSubmission = {
          submittedAt: Date.now(),
          studentUid: currentUser.uid,
          payload: normalisedPayload,
          ...(await staffFieldsFor(session, currentUser)),
        };

        await setDoc(
          doc(db, SESSIONS_COLLECTION, session.id, 'submissions', docId),
          submission
        );
        dispatch({ type: 'saveSucceeded', at: Date.now() });
      } catch (err) {
        console.error('[MiniAppStudentApp] Submission write failed:', err);
        dispatch({ type: 'saveFailed', payload });
      }
    },
    [session]
  );

  const submit = useCallback(
    async (payload: unknown) => {
      if (paused && submissionsEnabled) {
        heldPayloadRef.current = { payload };
        return;
      }
      if (!submissionsEnabled) return;
      if (savingRef.current) {
        queuedPostRef.current = { payload };
        return;
      }
      savingRef.current = true;
      try {
        let next: { payload: unknown } | null = { payload };
        while (next) {
          await writeSubmission(next.payload);
          next = queuedPostRef.current;
          queuedPostRef.current = null;
        }
      } finally {
        savingRef.current = false;
      }
    },
    [submissionsEnabled, paused, writeSubmission]
  );

  useEffect(() => {
    if (paused || !heldPayloadRef.current) return;
    const { payload } = heldPayloadRef.current;
    heldPayloadRef.current = null;
    void submit(payload);
  }, [paused, submit]);

  const replyToFrame = useCallback(
    (requestId: string | undefined, message: Record<string, unknown>) => {
      if (!requestId) return;
      iframeRef.current?.contentWindow?.postMessage(
        { type: MSG_SUBMIT_RESULT, requestId, ...message },
        '*'
      );
    },
    []
  );

  const sendV2 = useCallback(
    async (payload: unknown, request: SubmitRequest) => {
      dispatch({ type: 'saveStarted' });
      try {
        const result = await submitMiniAppResult(
          session.id,
          request.kind,
          payload
        );
        dispatch({
          type: 'saveSucceeded',
          at: Date.now(),
          attemptsUsed: result.attempt,
        });
        replyToFrame(request.requestId, { ok: true, result });
      } catch (err) {
        const code = submitErrorCode(err);
        replyToFrame(request.requestId, {
          ok: false,
          error: {
            code,
            message: err instanceof Error ? err.message : 'Not saved.',
          },
        });
        if (code === 'attempts-exhausted') {
          dispatch({ type: 'attemptsExhausted' });
        } else if (code === 'invalid-result') {
          logError('MiniAppStudentApp.invalidResult', err, {
            sessionId: session.id,
          });
          dispatch({ type: 'saveCleared' });
        } else {
          dispatch({ type: 'saveFailed', payload, request });
        }
      }
    },
    [session.id, replyToFrame]
  );

  const submitV2 = useCallback(
    async (payload: unknown, request: SubmitRequest) => {
      if (!submissionsEnabled) {
        replyToFrame(request.requestId, {
          ok: false,
          error: {
            code: 'submissions-off',
            message: 'Not taking submissions.',
          },
        });
        return;
      }
      if (paused) {
        heldRequestRef.current = { payload, request };
        return;
      }
      if (savingRef.current) {
        if (request.kind === 'legacy') {
          queuedPostRef.current = { payload };
          return;
        }
        replyToFrame(request.requestId, {
          ok: false,
          error: { code: 'busy', message: 'Already saving.' },
        });
        return;
      }
      savingRef.current = true;
      try {
        let next: { payload: unknown; request: SubmitRequest } | null = {
          payload,
          request,
        };
        while (next) {
          await sendV2(next.payload, next.request);
          const queued: { payload: unknown } | null = queuedPostRef.current;
          queuedPostRef.current = null;
          next = queued
            ? { payload: queued.payload, request: { kind: 'legacy' } }
            : null;
        }
      } finally {
        savingRef.current = false;
      }
    },
    [submissionsEnabled, paused, replyToFrame, sendV2]
  );

  useEffect(() => {
    if (paused || !heldRequestRef.current) return;
    const { payload, request } = heldRequestRef.current;
    heldRequestRef.current = null;
    void submitV2(payload, request);
  }, [paused, submitV2]);

  const markDone = useCallback(async () => {
    if ((hasSubmitted && !doneFailed) || paused || savingRef.current) return;
    const currentUser = auth.currentUser;
    if (!currentUser) {
      console.warn('[MiniAppStudentApp] No auth user; skipping mark-done.');
      return;
    }
    savingRef.current = true;
    dispatch({ type: 'doneStarted' });
    try {
      if (isV2) {
        await submitMiniAppResult(session.id, 'done', null);
      } else {
        await writeDoneMarker(session, currentUser);
      }
      dispatch({ type: 'doneSucceeded', at: Date.now() });
    } catch (err) {
      console.error('[MiniAppStudentApp] Mark-done write failed:', err);
      dispatch(
        submitErrorCode(err) === 'attempts-exhausted'
          ? { type: 'attemptsExhausted' }
          : { type: 'doneFailed' }
      );
    } finally {
      savingRef.current = false;
    }
    const queued = queuedPostRef.current;
    queuedPostRef.current = null;
    if (queued) {
      void (isV2
        ? submitV2(queued.payload, { kind: 'legacy' })
        : submit(queued.payload));
    }
  }, [session, hasSubmitted, doneFailed, paused, isV2, submit, submitV2]);

  const handleMessage = useCallback(
    (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as {
        type?: string;
        payload?: unknown;
        requestId?: unknown;
      } | null;
      if (isV2) {
        if (data?.type === MSG_SUBMIT && typeof data.requestId === 'string')
          void submitV2(data.payload, {
            kind: 'result',
            requestId: data.requestId,
          });
        else if (data?.type === MSG_LEGACY_RESULT)
          void submitV2(data.payload, { kind: 'legacy' });
        return;
      }
      if (data?.type !== MSG_LEGACY_RESULT) return;
      void submit(data.payload);
    },
    [submit, submitV2, isV2]
  );

  useEffect(() => {
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [handleMessage]);

  useEffect(() => {
    if (status.kind !== 'saved') return;
    const timeout = window.setTimeout(
      () => dispatch({ type: 'savedToastExpired' }),
      2500
    );
    return () => window.clearTimeout(timeout);
  }, [status]);

  const appHtml = useMiniAppHtml({
    html: session.appHtml,
    htmlFile: session.appHtmlFile,
  });
  const rawHtml = appHtml.status === 'ready' ? appHtml.html : '';
  const srcDoc = useMemo(() => {
    const shimmed = injectStorageShim(rawHtml);
    const html = isV2 ? injectMiniAppHelper(shimmed) : shimmed;
    return menuGuardInjected ? injectContextMenuGuard(html) : html;
  }, [isV2, rawHtml, menuGuardInjected]);

  if (view.kind === 'excluded') return <AssignmentExcludedNotice />;
  if (view.kind === 'turnedIn') {
    return <TurnedInScreen session={session} />;
  }
  if (windowHeld && studentWindow.state === 'upcoming') {
    return (
      <StudentPeriodLockedScreen
        title={session.appTitle}
        lock={periodLockState(
          session,
          [],
          studentWindow.now,
          null,
          studentWindow
        )}
      />
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-white flex flex-col">
      <MiniAppHtmlGate state={appHtml}>
        {() => (
          <iframe
            ref={iframeRef}
            srcDoc={srcDoc}
            title={session.appTitle}
            sandbox="allow-scripts allow-forms allow-modals"
            className="flex-1 w-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope"
            onLoad={handleIframeLoad}
          />
        )}
      </MiniAppHtmlGate>
      {paused && (
        <StudentPeriodPausedOverlay
          closed={windowHeld && !periodPaused && !pausedAlone}
          alone={pausedAlone}
        />
      )}
      <SubmissionStatusOverlay
        status={status}
        doneFailed={doneFailed}
        onRetryDone={() => void markDone()}
        onRetry={(payload) =>
          status.kind === 'error' && status.request
            ? void submitV2(payload, { kind: status.request.kind })
            : void submit(payload)
        }
      />
      {/* "I'm Done" button — allows students to mark the assignment complete
          regardless of whether the mini-app itself has a submit button.
          Hidden for view-only shares (no submissions tracked) and once the
          student has submitted (via app or this button). */}
      {!isViewOnly && !hasSubmitted && !paused && (
        <Button
          onClick={() => void markDone()}
          disabled={status.kind === 'submitting'}
          aria-label="Mark this assignment as done"
          variant="outline"
          size="sm"
          textCase="sentence"
          shape="xl"
          className="fixed bottom-4 right-4 [html[data-student-help]_&]:bottom-20 z-20 shadow-lg select-none"
        >
          {status.kind === 'submitting' ? (
            <>
              <Spinner size="xs" />
              Saving…
            </>
          ) : (
            <>
              <Flag className="w-3.5 h-3.5 text-emerald-600" />
              I&apos;m Done
            </>
          )}
        </Button>
      )}
      {hasSubmitted && status.kind !== 'submitting' && (
        <div className="fixed bottom-4 right-4 [html[data-student-help]_&]:bottom-20 z-20">
          <BackToModuleLink
            session={session}
            className={BACK_TO_MODULE_CLASS}
          />
        </div>
      )}
    </div>
  );
};

const SubmissionStatusOverlay: React.FC<{
  status: SubmissionStatus;
  doneFailed: boolean;
  onRetry: (payload: unknown) => void;
  onRetryDone: () => void;
}> = ({ status, doneFailed, onRetry, onRetryDone }) => {
  const showDoneFailure =
    doneFailed && (status.kind === 'idle' || status.kind === 'saved');
  if (status.kind === 'idle' && !showDoneFailure) return null;

  const base =
    'fixed bottom-4 left-1/2 -translate-x-1/2 z-20 rounded-xl px-4 py-3 shadow-lg flex items-center gap-2 text-sm font-medium';

  if (status.kind === 'submitting') {
    return (
      <div
        className={`${base} bg-white text-slate-900 border border-slate-200`}
        role="status"
      >
        <Spinner size="sm" />
        Saving your answer…
      </div>
    );
  }

  if (status.kind === 'saved' && !showDoneFailure) {
    return (
      <div
        className={`${base} bg-emerald-700 text-white`}
        role="status"
        aria-live="polite"
      >
        <CheckCircle2 className="w-4 h-4" />
        Saved
      </div>
    );
  }

  return (
    <div
      className={`${base} bg-red-600 text-white`}
      role="alert"
      aria-live="assertive"
    >
      <AlertCircle className="w-4 h-4" />
      <span>
        {status.kind === 'error'
          ? "Couldn't save your answer."
          : 'Your work could not be submitted.'}
      </span>
      <button
        onClick={() =>
          status.kind === 'error' ? onRetry(status.payload) : onRetryDone()
        }
        className="inline-flex items-center gap-1 rounded-lg bg-white/20 hover:bg-white/30 px-2 py-1 text-xs font-bold"
      >
        <RefreshCw className="w-3 h-3" />
        Retry
      </button>
    </div>
  );
};

const FullPageLoader: React.FC<{ message: string }> = ({ message }) => (
  <PageLoader label={message} className="bg-slate-50" />
);

const ErrorScreen: React.FC<{ message: string }> = ({ message }) => (
  <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-4 p-8 text-center">
    <AlertCircle className="w-12 h-12 text-red-600" />
    <h1 className="text-slate-900 text-xl font-bold">Something went wrong</h1>
    <p className="text-slate-600 max-w-sm">{message}</p>
  </div>
);

const TurnedInScreen: React.FC<{ session: MiniAppSession }> = ({ session }) => (
  <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-4 p-8 text-center">
    <CheckCircle2 className="w-10 h-10 text-emerald-600" />
    <h1 className="text-slate-900 text-xl font-bold">Submitted</h1>
    <p className="text-slate-600 max-w-sm">{session.appTitle}</p>
    <BackToModuleLink session={session} className={BACK_TO_MODULE_CLASS} />
  </div>
);

const EndedScreen: React.FC<{ appTitle: string }> = ({ appTitle }) => (
  <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-4 p-8 text-center">
    <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mb-2">
      <Box className="w-8 h-8 text-slate-500" />
    </div>
    <CheckCircle2 className="w-8 h-8 text-emerald-600" />
    <h1 className="text-slate-900 text-xl font-bold">Session Ended</h1>
    <p className="text-slate-600 max-w-sm">
      The &ldquo;{appTitle}&rdquo; assignment has been closed by your teacher.
    </p>
  </div>
);
