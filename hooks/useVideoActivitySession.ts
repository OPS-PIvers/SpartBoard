import { warningTakeBack, type UnlockOpts } from '@/utils/unlockWarning';
import { vaGradeRef } from '@/utils/videoActivityGradeDocs';
import {
  PLC_VIDEO_RESULTS_FEATURE,
  type VideoActivityPlcLink,
} from '@/utils/plcVideoResults';
import { districtOf, sessionDistrictStamp } from '@/utils/sessionDistrict';
import { withVerifiedClassesRetry } from '@/utils/verifiedClassesRefresh';
import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useContext,
  useMemo,
} from 'react';
import {
  doc,
  collection,
  setDoc,
  getDoc,
  onSnapshot,
  updateDoc,
  arrayUnion,
  increment,
  runTransaction,
  Unsubscribe,
  query,
  where,
  orderBy,
  writeBatch,
  type DocumentReference,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { signInWithCustomToken } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { db, auth, functions } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { resolveAllowAnonymousJoin } from '@/utils/anonymousJoinStamp';
import {
  sessionClassPredicate,
  targetingKey,
  targetsFromKey,
} from '@/utils/sessionClassFilter';
import {
  dropPinLoginFromOtherSession,
  markPinLoginInThisTab,
} from '@/utils/pinLoginScope';
import {
  PAGE_PROTECTIONS_FEATURE,
  SCHOOL_PROFILE_FEATURE,
} from '@/utils/pageProtections';
import { AuthContext } from '@/context/AuthContextValue';
import {
  ANONYMOUS_JOIN_BLOCKED_MESSAGE,
  isAnonymousJoinBlocked,
} from '@/utils/anonymousJoin';
import {
  computeResponseKey,
  encodeResponseKeySegment,
  AttemptLimitReachedError,
} from '@/hooks/useQuizSession';
import { videoRetakeCheck } from '@/hooks/quizSession/retakeGate';
import { resultsPublishedToStudent } from '@/utils/quizResultsVisibility';
import { normalizeVideoActivitySession } from '@/utils/videoActivityNormalize';
import { isLiveVideoActivitySession } from '@/utils/videoActivityLive';
import {
  QUIZ_CONTENT_COLLECTION,
  QUIZ_CONTENT_DOC,
} from '@/utils/quizSessionContent';
import {
  hasPeriodAccess,
  nextScheduledOpen,
  pickPeriodKey,
  studentCanEnter,
  studentPeriodKeys,
} from '@/utils/periodAccess';
import { getServerNow, retryWithFreshClock } from '@/utils/serverTime';
import { studentPreviewBlocksWrite } from '@/utils/viewAsTab';
import { acceptsStudents } from '@/utils/sessionLifecycle';
import {
  createLeadingTrailingThrottle,
  RESPONSES_THROTTLE_MS,
} from '@/utils/snapshotThrottle';
import {
  AssignmentAudience,
  AssignmentMode,
  VideoActivitySession,
  VideoActivityResponse,
  VideoActivityAttemptLedger,
  VideoActivityData,
  VideoActivityAnswer,
  VideoActivitySessionSettings,
  VideoActivitySessionOptions,
  VideoActivitySessionMode,
  VideoActivityCheckResult,
  TabExit,
} from '@/types';
import { useSandboxedVideoActivitySession } from './useTourSandboxed';
import {
  isStaffAudience,
  readStaffIdentity,
  staffResponseFields,
} from '@/utils/staffAudience';
import {
  completionPatch,
  isVaResponseCompleted,
  rejoinOutcome,
  unlockPatch,
} from '@/utils/videoActivityState';
import { currentShortAnswerGrading } from '@/utils/videoActivityGrading';
import {
  buildVideoActivitySessionDoc,
  setVideoActivitySessionDocs,
  type VideoActivitySessionWindow,
} from '@/utils/videoActivitySessionDoc';

const SESSIONS_COLLECTION = 'video_activity_sessions';
const RESPONSES_SUBCOLLECTION = 'responses';
const VIDEO_ACTIVITY_ATTEMPT_LEDGER_COLLECTION =
  'video_activity_attempt_ledger';

function videoActivityLedgerKey(
  assignmentId: string,
  studentUid: string
): string {
  return `${assignmentId}__${studentUid}`;
}

export interface UseVideoActivitySessionTeacherResult {
  createSession: (
    activity: VideoActivityData,
    teacherUid: string,
    allowedPins?: string[],
    settings?: Partial<VideoActivitySessionSettings>,
    assignmentName?: string,
    classIds?: string[],
    periodNames?: string[],
    rosterIds?: string[],
    mode?: AssignmentMode,
    classPeriodByClassId?: Record<string, string>,
    sessionOptions?: VideoActivitySessionOptions,
    periodGate?: Pick<VideoActivitySession, 'accessMode' | 'periodAccess'>,
    sessionMode?: VideoActivitySessionMode,
    audience?: AssignmentAudience,
    window?: VideoActivitySessionWindow,
    plcLink?: VideoActivityPlcLink
  ) => Promise<string>;
  sessions: VideoActivitySession[];
  sessionsLoading: boolean;
  subscribeToActivitySessions: (activityId: string, teacherUid: string) => void;
  unsubscribeFromActivitySessions: () => void;
  renameSession: (sessionId: string, assignmentName: string) => Promise<void>;
  endSession: (sessionId: string) => Promise<void>;
  responses: VideoActivityResponse[];
  liveSession: VideoActivitySession | null;
  subscribeToSession: (sessionId: string) => void;
  unsubscribeFromSession: () => void;
  unlockStudentAttempt: (
    sessionId: string,
    responseKey: string,
    opts?: UnlockOpts
  ) => Promise<void>;
  loading: boolean;
  error: string | null;
}

export const useVideoActivitySessionTeacher =
  (): UseVideoActivitySessionTeacherResult => {
    const [sessions, setSessions] = useState<VideoActivitySession[]>([]);
    const [sessionsLoading, setSessionsLoading] = useState(false);
    const [responses, setResponses] = useState<VideoActivityResponse[]>([]);
    const [liveSession, setLiveSession] = useState<VideoActivitySession | null>(
      null
    );
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const unsubRef = useRef<Unsubscribe | null>(null);
    const sessionDocUnsubRef = useRef<Unsubscribe | null>(null);
    const sessionsUnsubRef = useRef<Unsubscribe | null>(null);
    const authContext = useContext(AuthContext);
    const tabAwayTimerOn =
      authContext?.canAccessFeature?.('tab-away-timer') === true;
    const pageProtectionsOn =
      authContext?.canAccessFeature?.(PAGE_PROTECTIONS_FEATURE) === true;
    const schoolProfileOn =
      authContext?.canAccessFeature?.(SCHOOL_PROFILE_FEATURE) === true;
    const plcVideoResultsOn =
      authContext?.canAccessFeature?.(PLC_VIDEO_RESULTS_FEATURE) === true;
    const authRef = useRef(authContext);
    useEffect(() => {
      authRef.current = authContext;
    }, [authContext]);

    const createSession = useCallback(
      async (
        activity: VideoActivityData,
        teacherUid: string,
        allowedPins: string[] = [],
        settings?: Partial<VideoActivitySessionSettings>,
        assignmentName?: string,
        classIds: string[] = [],
        periodNames: string[] = [],
        rosterIds: string[] = [],
        mode: AssignmentMode = 'submissions',
        classPeriodByClassId?: Record<string, string>,
        sessionOptions?: VideoActivitySessionOptions,
        periodGate?: Pick<VideoActivitySession, 'accessMode' | 'periodAccess'>,
        sessionMode: VideoActivitySessionMode = 'student',
        audience?: AssignmentAudience,
        window?: VideoActivitySessionWindow,
        plcLink?: VideoActivityPlcLink
      ): Promise<string> => {
        const sessionId = crypto.randomUUID();
        const allowAnonymousJoin = await resolveAllowAnonymousJoin(
          () => authRef.current,
          teacherUid,
          rosterIds
        );
        const trimmedAssignmentName = assignmentName?.trim();
        const docs = buildVideoActivitySessionDoc({
          sessionId,
          activity,
          teacherUid,
          assignmentName:
            trimmedAssignmentName && trimmedAssignmentName.length > 0
              ? trimmedAssignmentName
              : `${activity.title} ${new Date().toLocaleString()}`,
          settings: {
            autoPlay: settings?.autoPlay ?? false,
            requireCorrectAnswer: settings?.requireCorrectAnswer ?? true,
            allowSkipping: settings?.allowSkipping ?? false,
          },
          sessionOptions,
          status: 'active',
          now: Date.now(),
          gates: {
            tabAwayTimerOn,
            pageProtectionsOn,
            allowAnonymousJoin,
            schoolProfileOn,
          },
          mode,
          sessionMode,
          allowedPins,
          classIds,
          periodNames,
          rosterIds,
          classPeriodByClassId,
          periodGate,
          audience,
          window,
          plcLink: plcVideoResultsOn ? plcLink : undefined,
        });

        const district = await sessionDistrictStamp();
        await withVerifiedClassesRetry(teacherUid, classIds.length > 0, () => {
          const batch = writeBatch(db);
          setVideoActivitySessionDocs(batch, db, docs, district);
          return batch.commit();
        });

        return sessionId;
      },
      [tabAwayTimerOn, pageProtectionsOn, schoolProfileOn, plcVideoResultsOn]
    );

    const subscribeToActivitySessions = useCallback(
      (activityId: string, teacherUid: string) => {
        if (sessionsUnsubRef.current) {
          sessionsUnsubRef.current();
          sessionsUnsubRef.current = null;
        }

        setSessionsLoading(true);
        sessionsUnsubRef.current = onSnapshot(
          query(
            collection(db, SESSIONS_COLLECTION),
            where('activityId', '==', activityId),
            where('teacherUid', '==', teacherUid),
            orderBy('createdAt', 'desc')
          ),
          (snap) => {
            setSessions(
              snap.docs.map((sessionDoc) => {
                const data = sessionDoc.data() as Partial<VideoActivitySession>;
                return normalizeVideoActivitySession(sessionDoc.id, data);
              })
            );
            setSessionsLoading(false);
          },
          (err) => {
            console.error(
              '[useVideoActivitySessionTeacher] Activity session list error:',
              err
            );
            setSessions([]);
            setSessionsLoading(false);
          }
        );
      },
      []
    );

    const unsubscribeFromActivitySessions = useCallback(() => {
      if (sessionsUnsubRef.current) {
        sessionsUnsubRef.current();
        sessionsUnsubRef.current = null;
      }
      setSessions([]);
      setSessionsLoading(false);
    }, []);

    const renameSession = useCallback(
      async (sessionId: string, assignmentName: string): Promise<void> => {
        await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId), {
          assignmentName: assignmentName.trim(),
        });
      },
      []
    );

    const endSession = useCallback(async (sessionId: string): Promise<void> => {
      const now = Date.now();
      await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId), {
        status: 'ended',
        endedAt: now,
        expiresAt: now,
      });
    }, []);

    const subscribeToSession = useCallback((sessionId: string) => {
      if (unsubRef.current) {
        unsubRef.current();
        unsubRef.current = null;
      }
      if (sessionDocUnsubRef.current) {
        sessionDocUnsubRef.current();
        sessionDocUnsubRef.current = null;
      }

      setResponses([]);
      setLiveSession(null);
      setLoading(true);
      setError(null);
      const throttle = createLeadingTrailingThrottle<VideoActivityResponse[]>(
        setResponses,
        RESPONSES_THROTTLE_MS
      );

      const responsesUnsub = onSnapshot(
        collection(db, SESSIONS_COLLECTION, sessionId, RESPONSES_SUBCOLLECTION),
        (snap) => {
          const list = snap.docs.map((d) => {
            const data = d.data() as VideoActivityResponse;
            return {
              ...data,
              grading: currentShortAnswerGrading(data),
              _responseKey: d.id,
            };
          });
          throttle.push(list);
          setLoading(false);
        },
        (err) => {
          logError('useVideoActivitySessionTeacher.responsesListener', err, {
            sessionId,
          });
          setLoading(false);
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load session responses.'
          );
        }
      );

      unsubRef.current = () => {
        throttle.flush();
        responsesUnsub();
      };

      sessionDocUnsubRef.current = onSnapshot(
        doc(db, SESSIONS_COLLECTION, sessionId),
        (snap) => {
          if (snap.exists()) {
            setLiveSession(normalizeVideoActivitySession(snap.id, snap.data()));
          } else {
            setLiveSession(null);
          }
        },
        (err) => {
          logError('useVideoActivitySessionTeacher.sessionDocListener', err, {
            sessionId,
          });
          setError(
            err instanceof Error ? err.message : 'Failed to load session.'
          );
        }
      );
    }, []);

    const unlockStudentAttempt = useCallback(
      async (
        sessionId: string,
        responseKey: string,
        opts?: UnlockOpts
      ): Promise<void> => {
        const responseRef = doc(
          db,
          SESSIONS_COLLECTION,
          sessionId,
          RESPONSES_SUBCOLLECTION,
          responseKey
        );
        const snap = await getDoc(responseRef);
        if (!snap.exists()) {
          throw new Error(
            'Student response not found — they may have already been removed or rejoined.'
          );
        }
        const existing = snap.data() as VideoActivityResponse;

        const ledgerRef =
          sessionId && existing.studentUid
            ? doc(
                db,
                VIDEO_ACTIVITY_ATTEMPT_LEDGER_COLLECTION,
                videoActivityLedgerKey(sessionId, existing.studentUid)
              )
            : null;
        const ledgerSnap = ledgerRef ? await getDoc(ledgerRef) : null;

        const batch = writeBatch(db);
        batch.delete(vaGradeRef(sessionId, responseKey));
        batch.update(responseRef, {
          ...unlockPatch(existing, Date.now()),
          ...warningTakeBack(existing, opts?.takeBackWarning),
        });
        if (ledgerRef && ledgerSnap?.exists()) {
          const ledgerCurrent =
            (ledgerSnap.data() as VideoActivityAttemptLedger | undefined)
              ?.completedAttempts ?? 0;
          batch.update(ledgerRef, {
            completedAttempts: Math.max(0, ledgerCurrent - 1),
          });
        }
        await batch.commit();
      },
      []
    );

    const unsubscribeFromSession = useCallback(() => {
      if (unsubRef.current) {
        unsubRef.current();
        unsubRef.current = null;
      }
      if (sessionDocUnsubRef.current) {
        sessionDocUnsubRef.current();
        sessionDocUnsubRef.current = null;
      }
      setResponses([]);
      setLiveSession(null);
      setError(null);
    }, []);

    useEffect(() => {
      return () => {
        if (sessionsUnsubRef.current) {
          sessionsUnsubRef.current();
          sessionsUnsubRef.current = null;
        }
        if (unsubRef.current) {
          unsubRef.current();
          unsubRef.current = null;
        }
        if (sessionDocUnsubRef.current) {
          sessionDocUnsubRef.current();
          sessionDocUnsubRef.current = null;
        }
      };
    }, []);

    const classTargets = targetingKey(liveSession);
    const keepClass = useMemo(
      () => sessionClassPredicate(targetsFromKey(classTargets)),
      [classTargets]
    );
    const visibleResponses = useMemo(() => {
      const kept = responses.filter(keepClass);
      return kept.length === responses.length ? responses : kept;
    }, [responses, keepClass]);

    return useSandboxedVideoActivitySession({
      createSession,
      sessions,
      sessionsLoading,
      subscribeToActivitySessions,
      unsubscribeFromActivitySessions,
      renameSession,
      endSession,
      responses: visibleResponses,
      liveSession,
      subscribeToSession,
      unsubscribeFromSession,
      unlockStudentAttempt,
      loading,
      error,
    });
  };

export type StudentJoinStatus =
  'idle' | 'loading' | 'joined' | 'error' | 'not-found' | 'pin-rejected';

export interface UseVideoActivitySessionStudentResult {
  session: VideoActivitySession | null;
  myResponse: VideoActivityResponse | null;
  joinStatus: StudentJoinStatus;
  error: string | null;
  lookupSession: (sessionId: string) => Promise<VideoActivitySession | null>;
  joinSession: (
    sessionId: string,
    pin: string | undefined,
    classPeriod?: string
  ) => Promise<void>;
  previewResponse: (sessionId: string, responseDocId: string) => Promise<void>;
  submitAnswer: (
    questionId: string,
    answer: string,
    isCorrect?: boolean
  ) => Promise<void>;
  checkAnswer: (
    questionId: string,
    answer: string
  ) => Promise<VideoActivityCheckResult>;
  completeActivity: () => Promise<void>;
  reportTabSwitch: () => Promise<number>;
  saveTabExits: (exits: TabExit[]) => Promise<void>;
  periodKeys: string[];
  contentPending: boolean;
  retakePending: boolean;
  responseDocId: string | null;
}

type VideoActivitySessionContent = Pick<
  VideoActivitySession,
  'publicQuestions'
>;

function seatRef(sessionId: string, uid: string) {
  return doc(db, SESSIONS_COLLECTION, sessionId, 'seats', uid);
}

export const useVideoActivitySessionStudent =
  (): UseVideoActivitySessionStudentResult => {
    const [session, setSession] = useState<VideoActivitySession | null>(null);
    const [myResponse, setMyResponse] = useState<VideoActivityResponse | null>(
      null
    );
    const [joinStatus, setJoinStatus] = useState<StudentJoinStatus>('idle');
    const [error, setError] = useState<string | null>(null);
    const [sessionId, setSessionId] = useState<string | null>(null);
    const [responseDocId, setResponseDocId] = useState<string | null>(null);
    const [periodKeys, setPeriodKeys] = useState<string[]>([]);
    const [retakePending, setRetakePending] = useState(false);
    const deferredResetRef = useRef<{
      ref: DocumentReference;
      updates: Record<string, unknown>;
      allowed: (session: VideoActivitySession) => boolean;
    } | null>(null);

    const runDeferredReset = useCallback((s: VideoActivitySession) => {
      const pending = deferredResetRef.current;
      if (!pending || studentPreviewBlocksWrite()) return;
      if (!pending.allowed(s)) return;
      deferredResetRef.current = null;
      updateDoc(pending.ref, pending.updates).then(
        () => setRetakePending(false),
        (err: unknown) => {
          deferredResetRef.current = pending;
          logError('useVideoActivitySessionStudent.deferredReset', err, {
            responseDocId: pending.ref.id,
          });
        }
      );
    }, []);

    useEffect(() => {
      if (!sessionId) return;

      const unsub = onSnapshot(
        doc(db, SESSIONS_COLLECTION, sessionId),
        (snap) => {
          if (snap.exists()) {
            const next = snap.data() as VideoActivitySession;
            setSession(next);
            runDeferredReset(next);
          }
        },
        (err) => {
          logError('useVideoActivitySessionStudent.sessionListener', err, {
            sessionId,
          });
        }
      );

      return unsub;
    }, [sessionId, runDeferredReset]);

    useEffect(() => {
      if (!sessionId || !responseDocId) return;

      const unsub = onSnapshot(
        doc(
          db,
          SESSIONS_COLLECTION,
          sessionId,
          RESPONSES_SUBCOLLECTION,
          responseDocId
        ),
        (snap) => {
          if (snap.exists()) {
            setMyResponse(snap.data() as VideoActivityResponse);
          }
        },
        (err) => {
          logError('useVideoActivitySessionStudent.responseListener', err, {
            sessionId,
            responseDocId,
          });
        }
      );

      return unsub;
    }, [sessionId, responseDocId]);

    const [content, setContent] = useState<VideoActivitySessionContent | null>(
      null
    );
    const [contentRetry, setContentRetry] = useState(0);
    const inContent = session?.questionsInContent === true;
    const gateUid = auth.currentUser?.uid ?? null;
    const gateSignature = inContent
      ? JSON.stringify([
          periodKeys.map((k) => session?.periodAccess?.[k] ?? null),
          gateUid ? (session?.studentAccess?.[gateUid] ?? null) : null,
          gateUid ? (session?.studentAccessFrom?.[gateUid] ?? null) : null,
          session?.status === 'ended',
        ])
      : '';
    useEffect(() => {
      if (!session || !hasPeriodAccess(session)) return;
      const nextOpen = nextScheduledOpen(
        session,
        periodKeys,
        getServerNow(),
        gateUid
      );
      if (nextOpen == null) return;
      const id = setTimeout(
        () => {
          setContentRetry((n) => n + 1);
          runDeferredReset(session);
        },
        Math.max(0, nextOpen - getServerNow()) + 1000
      );
      return () => clearTimeout(id);
    }, [session, periodKeys, runDeferredReset, gateUid]);
    useEffect(() => {
      if (!inContent || !sessionId || !responseDocId) return;
      return onSnapshot(
        doc(
          db,
          SESSIONS_COLLECTION,
          sessionId,
          QUIZ_CONTENT_COLLECTION,
          QUIZ_CONTENT_DOC
        ),
        (snap) => {
          if (snap.exists()) setContent(snap.data());
        },
        (err) => {
          if ((err as { code?: string }).code !== 'permission-denied') {
            logError('useVideoActivitySessionStudent.contentListener', err, {
              sessionId,
            });
          }
        }
      );
      // gateSignature and contentRetry re-run a denied read.
    }, [inContent, sessionId, responseDocId, gateSignature, contentRetry]);
    const mergedSession = useMemo<VideoActivitySession | null>(
      () =>
        session?.questionsInContent && content
          ? {
              ...session,
              publicQuestions: Array.isArray(content.publicQuestions)
                ? content.publicQuestions
                : [],
            }
          : session,
      [session, content]
    );

    const lookupSession = useCallback(
      async (targetSessionId: string): Promise<VideoActivitySession | null> => {
        try {
          const snap = await getDoc(
            doc(db, SESSIONS_COLLECTION, targetSessionId)
          );
          if (!snap.exists()) return null;
          return snap.data() as VideoActivitySession;
        } catch (err) {
          logError('useVideoActivitySessionStudent.lookupSession', err, {
            sessionId: targetSessionId,
          });
          return null;
        }
      },
      []
    );

    const joinSession = useCallback(
      async (
        targetSessionId: string,
        studentPin: string | undefined,
        classPeriod?: string
      ): Promise<void> => {
        if (studentPreviewBlocksWrite()) return;
        setJoinStatus('loading');
        setError(null);
        deferredResetRef.current = null;
        setRetakePending(false);

        try {
          const sessionSnap = await getDoc(
            doc(db, SESSIONS_COLLECTION, targetSessionId)
          );

          if (!sessionSnap.exists()) {
            setJoinStatus('not-found');
            setError(
              'This activity session was not found. Check the link and try again.'
            );
            return;
          }

          const sessionData = sessionSnap.data() as VideoActivitySession;

          let currentUser = auth.currentUser;
          if (!currentUser) {
            setJoinStatus('error');
            setError('Authentication required. Please refresh and try again.');
            return;
          }

          let isAnonymous = currentUser.isAnonymous;
          if (!isAnonymous) {
            const user = await dropPinLoginFromOtherSession(
              auth,
              targetSessionId
            );
            if (user) {
              currentUser = user;
              isAnonymous = user.isAnonymous;
            }
          }

          if (isAnonymous) {
            if (isAnonymousJoinBlocked(sessionData)) {
              setJoinStatus('error');
              setError(ANONYMOUS_JOIN_BLOCKED_MESSAGE);
              return;
            }
            if (!studentPin || studentPin.trim().length === 0) {
              setJoinStatus('error');
              setError('A roster PIN is required to join this activity.');
              return;
            }
            if (
              sessionData.allowedPins.length > 0 &&
              !sessionData.allowedPins.includes(studentPin)
            ) {
              setJoinStatus('pin-rejected');
              setError('Incorrect PIN. Please check with your teacher.');
              return;
            }
          }

          const closedMessage =
            'This activity has been closed by your teacher. Ask for a new link if you still need access.';
          const accepting = acceptsStudents('videoActivity', sessionData);
          const liveEnded =
            !accepting && isLiveVideoActivitySession(sessionData);
          if (!accepting && !liveEnded) {
            setJoinStatus('error');
            setError(closedMessage);
            return;
          }

          if (
            !liveEnded &&
            sessionData.expiresAt &&
            Date.now() > sessionData.expiresAt
          ) {
            setJoinStatus('error');
            setError(
              'This activity has expired. Contact your teacher for a new link.'
            );
            return;
          }

          const sessionHasRosters =
            Array.isArray(sessionData.rosterIds) &&
            sessionData.rosterIds.length > 0;
          let pinProven = false;
          if (
            isAnonymous &&
            studentPin &&
            studentPin.length > 0 &&
            sessionHasRosters
          ) {
            try {
              const callable = httpsCallable<
                {
                  kind: 'video-activity';
                  sessionId: string;
                  pin: string;
                  period?: string;
                },
                { matched: boolean; customToken?: string; reason?: string }
              >(functions, 'pinLoginV1');
              const res = await callable({
                kind: 'video-activity',
                sessionId: targetSessionId,
                pin: studentPin,
                period: classPeriod,
              });
              if (res.data.matched && res.data.customToken) {
                await signInWithCustomToken(auth, res.data.customToken);
                if (auth.currentUser)
                  markPinLoginInThisTab(auth.currentUser.uid);
                pinProven = true;
                const refreshed = auth.currentUser;
                if (refreshed) {
                  currentUser = refreshed;
                  isAnonymous = refreshed.isAnonymous;
                }
              }
            } catch (err) {
              const code =
                err && typeof err === 'object' && 'code' in err
                  ? (err as { code?: unknown }).code
                  : undefined;
              const expected = code === 'not-found' || code === 'unavailable';
              const safeErr =
                err instanceof Error ? err : new Error(String(err));
              if (expected) {
                logError(
                  'useVideoActivitySessionStudent.pinLoginBridge.expected',
                  safeErr,
                  { sessionId: targetSessionId, code: String(code) }
                );
              } else {
                console.error(
                  '[useVideoActivitySessionStudent.pinLoginBridge] unexpected failure — falling back to anonymous PIN flow:',
                  safeErr
                );
                logError(
                  'useVideoActivitySessionStudent.pinLoginBridge.unexpected',
                  safeErr,
                  { sessionId: targetSessionId }
                );
              }
            }
          }

          if (
            hasPeriodAccess(sessionData) &&
            isAnonymous &&
            sessionData.accessMode === 'assessment'
          ) {
            setJoinStatus('error');
            setError(
              'This activity needs your school sign-in. Sign in with your school account to join.'
            );
            return;
          }

          if (sessionData.mode === 'view-only') {
            setSessionId(targetSessionId);
            setResponseDocId(null);
            setMyResponse(null);
            setPeriodKeys([]);
            setContent(null);
            setSession(sessionData);
            setJoinStatus('joined');
            return;
          }

          const responseDocKey = computeResponseKey(
            currentUser.uid,
            isAnonymous,
            studentPin ?? '',
            classPeriod
          );

          if (
            isAnonymous &&
            encodeResponseKeySegment(studentPin) === 'default'
          ) {
            setJoinStatus('error');
            setError(
              'Your PIN is in an unsupported format. Please check the PIN your teacher gave you.'
            );
            return;
          }

          const responseRef = doc(
            db,
            SESSIONS_COLLECTION,
            targetSessionId,
            RESPONSES_SUBCOLLECTION,
            responseDocKey
          );
          let effectiveResponseRef = responseRef;
          let existingSnap: DocumentSnapshot | null = await getDoc(
            responseRef
          ).catch((err: unknown) => {
            if (
              !isAnonymous ||
              (err as { code?: string }).code !== 'permission-denied'
            )
              throw err;
            return null;
          });

          if (
            !existingSnap?.exists() &&
            isAnonymous &&
            responseDocKey !== currentUser.uid
          ) {
            const legacyRef = doc(
              db,
              SESSIONS_COLLECTION,
              targetSessionId,
              RESPONSES_SUBCOLLECTION,
              currentUser.uid
            );
            const legacySnap = await getDoc(legacyRef);
            if (legacySnap.exists()) {
              effectiveResponseRef = legacyRef;
              existingSnap = legacySnap;
            }
          }

          if (liveEnded) {
            if (!existingSnap?.exists()) {
              setJoinStatus('error');
              setError(closedMessage);
              return;
            }
            setSessionId(targetSessionId);
            setResponseDocId(effectiveResponseRef.id);
            setPeriodKeys([]);
            setContent(null);
            setSession(sessionData);
            setJoinStatus('joined');
            return;
          }

          let periodKey: string | null = null;
          let keys: string[] = [];
          if (hasPeriodAccess(sessionData)) {
            const existingClassId = existingSnap?.exists()
              ? (existingSnap.data() as VideoActivityResponse).classId
              : undefined;
            if (
              existingClassId &&
              existingClassId in sessionData.periodAccess
            ) {
              keys = [existingClassId];
            } else {
              let claims: string[] = [];
              if (!isAnonymous) {
                const tokenResult = await currentUser
                  .getIdTokenResult()
                  .catch(() => null);
                const raw = tokenResult?.claims?.classIds;
                if (Array.isArray(raw)) {
                  claims = raw.filter(
                    (c): c is string => typeof c === 'string'
                  );
                }
              }
              keys = studentPeriodKeys(sessionData, claims, classPeriod);
            }
            periodKey = pickPeriodKey(sessionData, keys, getServerNow());
            if (!periodKey) {
              setJoinStatus('error');
              setError(
                "You're not in a class this activity was assigned to. Ask your teacher."
              );
              return;
            }
          }
          const effectiveClassPeriod = periodKey
            ? (sessionData.periodAccess?.[periodKey]?.label ?? classPeriod)
            : classPeriod;
          const { uid } = currentUser;
          const classOpen = (s: VideoActivitySession) =>
            !periodKey || studentCanEnter(s, keys, uid, getServerNow());
          const canEnterNow = classOpen(sessionData);

          let ledgerCompleted = 0;
          if (!isAnonymous) {
            const ledgerRef = doc(
              db,
              VIDEO_ACTIVITY_ATTEMPT_LEDGER_COLLECTION,
              videoActivityLedgerKey(targetSessionId, currentUser.uid)
            );
            const ledgerSnap = await getDoc(ledgerRef).catch((err: unknown) => {
              logError('useVideoActivitySessionStudent.ledgerRead', err, {
                sessionId: targetSessionId,
                studentUid: currentUser.uid,
              });
              return null;
            });
            if (ledgerSnap?.exists()) {
              const ledger = ledgerSnap.data() as VideoActivityAttemptLedger;
              ledgerCompleted = ledger.completedAttempts ?? 0;
            }
          }

          const limit = sessionData.sessionOptions?.attemptLimit ?? null;

          if (existingSnap?.exists()) {
            const existing = existingSnap.data() as VideoActivityResponse;
            const outcome = rejoinOutcome(existing, ledgerCompleted, limit);
            if (outcome === 'resume-unlocked') {
              const resume = {
                completedAt: null,
                ...(effectiveClassPeriod &&
                existing.classPeriod !== effectiveClassPeriod
                  ? { classPeriod: effectiveClassPeriod }
                  : {}),
              };
              if (!canEnterNow) {
                deferredResetRef.current = {
                  ref: effectiveResponseRef,
                  updates: resume,
                  allowed: classOpen,
                };
                setRetakePending(true);
              } else
                await updateDoc(effectiveResponseRef, resume).catch(
                  (err: unknown) =>
                    logError(
                      'useVideoActivitySessionStudent.update-resume-unlocked',
                      err,
                      {
                        sessionId: targetSessionId,
                        responseDocId: responseDocKey,
                        studentUid: existing.studentUid,
                      }
                    )
                );
            } else if (outcome === 'at-cap') {
              throw new AttemptLimitReachedError();
            } else if (outcome === 'reset') {
              const reset = {
                completedAt: null,
                answers: [],
                ...(effectiveClassPeriod &&
                existing.classPeriod !== effectiveClassPeriod
                  ? { classPeriod: effectiveClassPeriod }
                  : {}),
              };
              const allowed = await videoRetakeCheck(
                targetSessionId,
                sessionData.teacherUid,
                keys,
                uid,
                isAnonymous
              );
              const resetRefused =
                allowed(sessionData) &&
                (await updateDoc(effectiveResponseRef, reset).then(
                  () => false,
                  (err: unknown) => {
                    if ((err as { code?: string }).code !== 'permission-denied')
                      throw err;
                    return true;
                  }
                ));
              const waitsForClass = (s: VideoActivitySession) =>
                !resultsPublishedToStudent(s, existing);
              if (
                resetRefused ||
                (!allowed(sessionData) &&
                  !canEnterNow &&
                  waitsForClass(sessionData))
              ) {
                deferredResetRef.current = {
                  ref: effectiveResponseRef,
                  updates: reset,
                  allowed: (s) => allowed(s) && waitsForClass(s),
                };
                setRetakePending(true);
              }
            }
          } else if (limit !== null && ledgerCompleted >= limit) {
            throw new AttemptLimitReachedError();
          } else {
            const staffIdentity = isStaffAudience(sessionData)
              ? await readStaffIdentity(currentUser)
              : null;
            const newResponse: VideoActivityResponse = {
              studentUid: currentUser.uid,
              joinedAt: getServerNow(),
              answers: [],
              completedAt: null,
              score: null,
              completedAttempts: 0,
              tabSwitchWarnings: 0,
              ...staffResponseFields(staffIdentity),
              ...(studentPin && (isAnonymous || pinProven)
                ? { pin: studentPin }
                : {}),
              ...(effectiveClassPeriod
                ? { classPeriod: effectiveClassPeriod }
                : {}),
              ...(periodKey ? { classId: periodKey } : {}),
            };
            await retryWithFreshClock(currentUser.uid, () => {
              const row = { ...newResponse, joinedAt: getServerNow() };
              return periodKey
                ? writeBatch(db)
                    .set(effectiveResponseRef, row)
                    .set(seatRef(targetSessionId, currentUser.uid), {
                      responseKey: effectiveResponseRef.id,
                    })
                    .commit()
                : setDoc(effectiveResponseRef, row);
            });
          }

          if (periodKey && existingSnap?.exists()) {
            await setDoc(seatRef(targetSessionId, currentUser.uid), {
              responseKey: effectiveResponseRef.id,
            }).catch((err: unknown) =>
              logError('useVideoActivitySessionStudent.seat', err, {
                sessionId: targetSessionId,
                responseDocId: effectiveResponseRef.id,
              })
            );
          }

          setSessionId(targetSessionId);
          setResponseDocId(effectiveResponseRef.id);
          setPeriodKeys(keys);
          setContent(null);
          if (periodKey) setContentRetry((n) => n + 1);
          setSession(sessionData);
          setJoinStatus('joined');
        } catch (err) {
          logError('useVideoActivitySessionStudent.joinSession', err, {
            sessionId: targetSessionId,
          });
          setJoinStatus('error');
          if (err instanceof AttemptLimitReachedError) {
            setError(err.message);
          } else {
            setError('Failed to join the session. Please try again.');
          }
        }
      },
      []
    );

    const submitAnswer = useCallback(
      async (
        questionId: string,
        answer: string,
        isCorrect?: boolean
      ): Promise<void> => {
        if (!sessionId || !responseDocId || studentPreviewBlocksWrite()) return;

        const responseRef = doc(
          db,
          SESSIONS_COLLECTION,
          sessionId,
          RESPONSES_SUBCOLLECTION,
          responseDocId
        );

        await runTransaction(db, async (tx) => {
          const snap = await tx.get(responseRef);
          if (!snap.exists()) return;
          const data = snap.data() as VideoActivityResponse;
          if (data.answers.some((a) => a.questionId === questionId)) return;
          const answerEntry: VideoActivityAnswer = {
            questionId,
            answer,
            answeredAt: Date.now(),
            ...(isCorrect === undefined ? {} : { isCorrect }),
          };
          tx.update(responseRef, { answers: arrayUnion(answerEntry) });
        });
      },
      [sessionId, responseDocId]
    );

    const sessionOrgId = districtOf(session).orgId;
    const completeActivity = useCallback(async (): Promise<void> => {
      if (!sessionId || !responseDocId || studentPreviewBlocksWrite()) return;

      const responseRef = doc(
        db,
        SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_SUBCOLLECTION,
        responseDocId
      );

      const studentUid = auth.currentUser?.uid ?? null;
      const isAnonymous = auth.currentUser?.isAnonymous ?? true;
      const activityId = session?.activityId ?? null;
      const teacherUid = session?.teacherUid ?? null;
      const writeLedger =
        !isAnonymous &&
        typeof studentUid === 'string' &&
        studentUid.length > 0 &&
        typeof sessionId === 'string' &&
        sessionId.length > 0 &&
        typeof activityId === 'string' &&
        activityId.length > 0 &&
        typeof teacherUid === 'string' &&
        teacherUid.length > 0;
      const ledgerRef = writeLedger
        ? doc(
            db,
            VIDEO_ACTIVITY_ATTEMPT_LEDGER_COLLECTION,
            videoActivityLedgerKey(sessionId, studentUid)
          )
        : null;

      await retryWithFreshClock(studentUid, () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(responseRef);
          if (!snap.exists()) return;
          const existing = snap.data() as VideoActivityResponse;
          if (isVaResponseCompleted(existing)) return;

          const ledgerSnap = ledgerRef ? await tx.get(ledgerRef) : null;

          const completedAt = getServerNow();
          const responseUpdates = completionPatch(existing, completedAt, {
            increment,
          });
          if (!responseUpdates) return;
          tx.update(responseRef, responseUpdates);

          if (ledgerRef && ledgerSnap) {
            if (ledgerSnap.exists()) {
              tx.update(ledgerRef, {
                completedAttempts: increment(1),
                lastAttemptAt: completedAt,
                lastSessionId: sessionId,
              });
            } else {
              const newLedger: VideoActivityAttemptLedger = {
                activityId: activityId as string,
                studentUid: studentUid as string,
                teacherUid: teacherUid as string,
                completedAttempts: 1,
                lastAttemptAt: completedAt,
                lastSessionId: sessionId,
                ...districtOf({ orgId: sessionOrgId }),
              };
              tx.set(ledgerRef, newLedger);
            }
          }
        })
      );
    }, [
      sessionId,
      responseDocId,
      session?.activityId,
      session?.teacherUid,
      sessionOrgId,
    ]);

    const myResponseRef = useRef<VideoActivityResponse | null>(null);
    // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers
    myResponseRef.current = myResponse;
    const warningCountRef = useRef(0);
    // Server-side counter is the source of truth; clamp to the higher
    // of the two so a stale snapshot in flight doesn't roll back the
    // local view briefly. Idempotent across re-renders, so we mutate the
    // ref directly in the render body instead of paying for an effect.
    // eslint-disable-next-line react-hooks/refs -- monotonic counter mirror, read only in handlers
    warningCountRef.current = Math.max(
      // eslint-disable-next-line react-hooks/refs -- monotonic counter mirror, read only in handlers
      warningCountRef.current,
      myResponse?.tabSwitchWarnings ?? 0
    );

    const reportTabSwitch = useCallback(async (): Promise<number> => {
      if (!sessionId || !responseDocId || studentPreviewBlocksWrite()) {
        return warningCountRef.current;
      }
      const responseRef = doc(
        db,
        SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_SUBCOLLECTION,
        responseDocId
      );
      const baseCount = Math.max(
        warningCountRef.current,
        myResponseRef.current?.tabSwitchWarnings ?? 0
      );
      try {
        await updateDoc(responseRef, {
          tabSwitchWarnings: increment(1),
        });
      } catch (err) {
        logError('useVideoActivitySessionStudent.reportTabSwitch', err, {
          sessionId,
          responseDocId,
        });
        throw err;
      }
      const newCount = baseCount + 1;
      warningCountRef.current = newCount;
      return newCount;
    }, [sessionId, responseDocId]);

    const saveTabExits = useCallback(
      async (exits: TabExit[]): Promise<void> => {
        if (!sessionId || !responseDocId || studentPreviewBlocksWrite()) return;
        await updateDoc(
          doc(
            db,
            SESSIONS_COLLECTION,
            sessionId,
            RESPONSES_SUBCOLLECTION,
            responseDocId
          ),
          { tabExits: exits }
        );
      },
      [sessionId, responseDocId]
    );

    const activeSessionId = session?.id ?? null;
    const checkAnswer = useCallback(
      async (
        questionId: string,
        answer: string
      ): Promise<VideoActivityCheckResult> => {
        if (!activeSessionId) throw new Error('No active session');
        if (studentPreviewBlocksWrite()) throw new Error('View-only');
        const callable = httpsCallable<
          { sessionId: string; questionId: string; answer: string },
          VideoActivityCheckResult
        >(functions, 'checkVideoActivityAnswerV1');
        const res = await callable({
          sessionId: activeSessionId,
          questionId,
          answer,
        });
        return res.data;
      },
      [activeSessionId]
    );

    const previewResponse = useCallback(
      async (targetSessionId: string, targetResponseDocId: string) => {
        setJoinStatus('loading');
        try {
          const snap = await getDoc(
            doc(db, SESSIONS_COLLECTION, targetSessionId)
          );
          if (!snap.exists()) {
            setJoinStatus('not-found');
            return;
          }
          setSessionId(targetSessionId);
          setResponseDocId(targetResponseDocId);
          setPeriodKeys([]);
          setContent(null);
          setSession(snap.data() as VideoActivitySession);
          setJoinStatus('joined');
        } catch (err) {
          logError('useVideoActivitySessionStudent.previewResponse', err, {
            sessionId: targetSessionId,
          });
          setJoinStatus('error');
        }
      },
      []
    );

    return {
      session: mergedSession,
      myResponse,
      joinStatus,
      error,
      lookupSession,
      joinSession,
      previewResponse,
      submitAnswer,
      checkAnswer,
      completeActivity,
      reportTabSwitch,
      saveTabExits,
      periodKeys,
      contentPending: inContent && !content,
      retakePending,
      responseDocId,
    };
  };
