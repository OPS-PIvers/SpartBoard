import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { withIssuedClassIds } from '@/utils/sessionClassIds';
import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  collection,
  doc,
  setDoc,
  onSnapshot,
  query,
  orderBy,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { withVerifiedClassesRetry } from '@/utils/verifiedClassesRefresh';
import { audienceSessionFields } from '@/utils/staffAudience';
import {
  AssignmentAudience,
  AssignmentMode,
  GuidedLearningSet,
  GuidedLearningSession,
  GuidedLearningResponse,
  GuidedLearningStep,
} from '@/types';
import {
  GL_CONTENT_COLLECTION,
  GL_CONTENT_DOC,
  mergeGuidedLearningSessionContent,
  type GuidedLearningSessionContent,
} from '@/utils/guidedLearningSessionContent';
import {
  hasPeriodAccess,
  nextScheduledOpen,
  pickPeriodKey,
  studentPeriodKeys,
} from '@/utils/periodAccess';
import { getServerNow } from '@/utils/serverTime';
import { toPublicStep } from '@/utils/guidedLearningPublicStep';
import { studentPreviewBlocksWrite } from '@/utils/viewAsTab';
import { assertGuidedLearningDocFits } from '@/utils/firestoreDocSize';
import { wellFormedGlResponse } from '@/utils/guidedLearningResponseShape';
import type { WorkKind } from '@/functions/src/shared/gradebookCore';
import { useSandboxedGuidedLearningSession } from './useTourSandboxed';

const GL_SESSIONS_COLLECTION = 'guided_learning_sessions';

export function isAnswerCorrect(
  step: GuidedLearningStep,
  answer: string | string[]
): boolean {
  const q = step.question;
  if (!q) return false;

  if (q.type === 'multiple-choice') {
    return typeof answer === 'string' && answer === q.correctAnswer;
  }

  if (q.type === 'matching') {
    if (!Array.isArray(answer) || !q.matchingPairs) return false;
    return (
      answer.length === q.matchingPairs.length &&
      q.matchingPairs.every((pair) =>
        answer.includes(`${pair.left}:${pair.right}`)
      )
    );
  }

  if (q.type === 'sorting') {
    if (!Array.isArray(answer) || !q.sortingItems) return false;
    return (
      answer.length === q.sortingItems.length &&
      answer.every((item, i) => item === q.sortingItems?.[i])
    );
  }

  return false;
}

export { toPublicStep };

export function dedupeStepsById(
  steps: GuidedLearningStep[]
): GuidedLearningStep[] {
  const seen = new Set<string>();
  const out: GuidedLearningStep[] = [];
  for (const s of steps) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  return out;
}

export interface GuidedLearningAssignmentWindow {
  openAt?: number;
  closeAt?: number;
  dueAt?: number;
  dueAtByClassId?: Record<string, number>;
}

export interface UseGuidedLearningSessionTeacherResult {
  responses: GuidedLearningResponse[];
  responsesLoading: boolean;
  createSession: (
    set: GuidedLearningSet,
    classIds?: string[],
    periodNames?: string[],
    rosterIds?: string[],
    assignmentMode?: AssignmentMode,
    assignmentWindow?: GuidedLearningAssignmentWindow,
    options?: { workKind?: WorkKind; audience?: AssignmentAudience },
    periodGate?: Pick<GuidedLearningSession, 'accessMode' | 'periodAccess'>
  ) => Promise<string>;
  subscribeToResponses: (sessionId: string) => () => void;
}

export const useGuidedLearningSessionTeacher = (
  teacherUid: string | undefined
): UseGuidedLearningSessionTeacherResult => {
  const [responses, setResponses] = useState<GuidedLearningResponse[]>([]);
  const [responsesLoading, setResponsesLoading] = useState(false);

  const createSession = useCallback(
    async (
      set: GuidedLearningSet,
      classIds: string[] = [],
      periodNames: string[] = [],
      rosterIds: string[] = [],
      assignmentMode: AssignmentMode = 'submissions',
      assignmentWindow?: GuidedLearningAssignmentWindow,
      options?: { workKind?: WorkKind; audience?: AssignmentAudience },
      periodGate?: Pick<GuidedLearningSession, 'accessMode' | 'periodAccess'>
    ): Promise<string> => {
      if (!teacherUid) throw new Error('Not authenticated');

      const sessionId = crypto.randomUUID();
      const publicSteps = dedupeStepsById(set.steps).map(toPublicStep);
      const imageKinds = set.imageKinds?.some((k) => k === 'video')
        ? set.imageKinds.slice(0, set.imageUrls.length)
        : undefined;
      const videoTrims = set.videoTrims?.some(Boolean)
        ? set.videoTrims.slice(0, set.imageUrls.length)
        : undefined;
      const inContent = !!periodGate?.periodAccess;

      const session: GuidedLearningSession = {
        id: sessionId,
        title: set.title,
        mode: set.mode,
        imageUrls: inContent ? [] : set.imageUrls,
        ...(imageKinds && !inContent ? { imageKinds } : {}),
        ...(videoTrims && !inContent ? { videoTrims } : {}),
        publicSteps: inContent ? [] : publicSteps,
        ...(inContent
          ? {
              stepsInContent: true,
              accessMode: periodGate?.accessMode,
              periodAccess: periodGate?.periodAccess,
            }
          : {}),
        teacherUid,
        createdAt: Date.now(),
        ...(classIds.length > 0 ? { classIds, classId: classIds[0] } : {}),
        ...(periodNames.length > 0 ? { periodNames } : {}),
        ...(rosterIds.length > 0 ? { rosterIds } : {}),
        assignmentMode,
        ...(assignmentWindow?.openAt !== undefined
          ? { openAt: assignmentWindow.openAt }
          : {}),
        ...(assignmentWindow?.closeAt !== undefined
          ? { closeAt: assignmentWindow.closeAt }
          : {}),
        ...(assignmentWindow?.dueAtByClassId &&
        Object.keys(assignmentWindow.dueAtByClassId).length > 0
          ? { dueAtByClassId: assignmentWindow.dueAtByClassId }
          : {}),
        ...(assignmentWindow?.dueAt !== undefined
          ? { dueAt: assignmentWindow.dueAt }
          : {}),
        ...(options?.workKind ? { workKind: options.workKind } : {}),
        ...audienceSessionFields(options?.audience),
        ...(set.schemaVersion ? { schemaVersion: set.schemaVersion } : {}),
        ...(set.hotspotPulse && set.hotspotPulse !== 'consistent'
          ? { hotspotPulse: set.hotspotPulse }
          : {}),
        ...(set.imageTransition && set.imageTransition !== 'none'
          ? { imageTransition: set.imageTransition }
          : {}),
        ...(set.welcomeEnabled &&
        (set.welcomeMessage?.trim() || set.welcomeImageUrl)
          ? {
              welcomeEnabled: true,
              ...(set.welcomeMessage?.trim()
                ? { welcomeMessage: set.welcomeMessage }
                : {}),
              ...(set.welcomeImageUrl
                ? {
                    welcomeImageUrl: set.welcomeImageUrl,
                    ...(set.welcomeImageAlt?.trim()
                      ? { welcomeImageAlt: set.welcomeImageAlt }
                      : {}),
                  }
                : {}),
            }
          : {}),
        ...(set.watchPace === 'calm' ? { watchPace: set.watchPace } : {}),
        playerV2: true,
      };

      const sessionRef = doc(db, GL_SESSIONS_COLLECTION, sessionId);
      const sessionPath = `${GL_SESSIONS_COLLECTION}/${sessionId}`;
      assertGuidedLearningDocFits(sessionPath, session);
      if (inContent) {
        const content: GuidedLearningSessionContent = {
          publicSteps,
          imageUrls: set.imageUrls,
          ...(imageKinds ? { imageKinds } : {}),
          ...(videoTrims ? { videoTrims } : {}),
        };
        assertGuidedLearningDocFits(
          `${sessionPath}/${GL_CONTENT_COLLECTION}/${GL_CONTENT_DOC}`,
          content
        );
        const stamped = {
          ...(await withIssuedClassIds(session)),
          ...(await sessionDistrictStamp()),
        };
        await withVerifiedClassesRetry(teacherUid, classIds.length > 0, () =>
          writeBatch(db)
            .set(sessionRef, stamped)
            .set(
              doc(
                db,
                GL_SESSIONS_COLLECTION,
                sessionId,
                GL_CONTENT_COLLECTION,
                GL_CONTENT_DOC
              ),
              content
            )
            .commit()
        );
      } else {
        const stamped = {
          ...(await withIssuedClassIds(session)),
          ...(await sessionDistrictStamp()),
        };
        await withVerifiedClassesRetry(teacherUid, classIds.length > 0, () =>
          setDoc(sessionRef, stamped)
        );
      }

      return `${window.location.origin}/guided-learning/${sessionId}`;
    },
    [teacherUid]
  );

  const subscribeToResponses = useCallback(
    (sessionId: string): (() => void) => {
      setResponsesLoading(true);
      const q = query(
        collection(db, GL_SESSIONS_COLLECTION, sessionId, 'responses'),
        orderBy('startedAt', 'asc')
      );
      const unsub = onSnapshot(
        q,
        (snap) => {
          const list = snap.docs.map((d) =>
            wellFormedGlResponse(d.data() as GuidedLearningResponse)
          );
          setResponses(list);
          setResponsesLoading(false);
        },
        (err) => {
          console.error('[useGuidedLearningSession] Responses error:', err);
          setResponsesLoading(false);
        }
      );
      return unsub;
    },
    []
  );

  return useSandboxedGuidedLearningSession({
    responses,
    responsesLoading,
    createSession,
    subscribeToResponses,
  });
};

export interface UseGuidedLearningSessionStudentResult {
  session: GuidedLearningSession | null;
  loading: boolean;
  error: string | null;
  submitResponse: (
    response: GuidedLearningResponse,
    opts?: { exists?: boolean }
  ) => Promise<void>;
  periodKeys: string[];
  contentPending: boolean;
  takeSeat: (
    classPeriod: string | null,
    claimClassIds: readonly string[]
  ) => Promise<boolean>;
}

type RawStudentSession = GuidedLearningSession & { imageUrl?: string };

export function normalizeStudentSession(
  raw: RawStudentSession
): GuidedLearningSession {
  const imageUrls =
    raw.imageUrls && raw.imageUrls.length > 0
      ? raw.imageUrls
      : raw.imageUrl
        ? [raw.imageUrl]
        : [];
  return {
    ...raw,
    imageUrls,
    publicSteps: raw.publicSteps.map((step) => ({
      ...step,
      imageIndex:
        imageUrls.length === 0
          ? 0
          : Math.min(Math.max(step.imageIndex ?? 0, 0), imageUrls.length - 1),
      showOverlay: step.showOverlay ?? 'none',
    })),
  };
}

export const useGuidedLearningSessionStudent = (
  sessionId: string,
  uid?: string | null
): UseGuidedLearningSessionStudentResult => {
  const [rawSession, setRawSession] = useState<RawStudentSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [periodKeys, setPeriodKeys] = useState<string[]>([]);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, GL_SESSIONS_COLLECTION, sessionId),
      (snap) => {
        if (!snap.exists()) {
          setRawSession(null);
          setError('This guided learning session was not found.');
        } else {
          setRawSession(snap.data() as RawStudentSession);
          setError(null);
        }
        setLoading(false);
      },
      (err) => {
        console.error('[useGuidedLearningSession] Snapshot error:', err);
        setRawSession((prev) => {
          if (prev === null) {
            setError('Failed to load the session. Please try again.');
          }
          return prev;
        });
        setLoading(false);
      }
    );
    return unsub;
  }, [sessionId]);

  const [content, setContent] = useState<GuidedLearningSessionContent | null>(
    null
  );
  const [contentRetry, setContentRetry] = useState(0);
  const inContent = rawSession?.stepsInContent === true;
  const gateSignature = inContent
    ? JSON.stringify([
        rawSession?.periodAccess ?? null,
        uid ? (rawSession?.studentAccess?.[uid] ?? null) : null,
        uid ? (rawSession?.studentAccessFrom?.[uid] ?? null) : null,
      ])
    : '';
  useEffect(() => {
    if (!rawSession || !hasPeriodAccess(rawSession)) return;
    const nextOpen = nextScheduledOpen(
      rawSession,
      periodKeys,
      getServerNow(),
      uid
    );
    if (nextOpen == null) return;
    const id = setTimeout(
      () => setContentRetry((n) => n + 1),
      Math.max(0, nextOpen - getServerNow()) + 1000
    );
    return () => clearTimeout(id);
  }, [rawSession, periodKeys, uid]);
  useEffect(() => {
    if (!inContent || !sessionId) return;
    return onSnapshot(
      doc(
        db,
        GL_SESSIONS_COLLECTION,
        sessionId,
        GL_CONTENT_COLLECTION,
        GL_CONTENT_DOC
      ),
      (snap) => {
        if (snap.exists())
          setContent(snap.data() as GuidedLearningSessionContent);
      },
      (err) => {
        if ((err as { code?: string }).code !== 'permission-denied') {
          console.error('[useGuidedLearningSession] Content error:', err);
        }
      }
    );
    // gateSignature and contentRetry re-run a denied read.
  }, [inContent, sessionId, gateSignature, contentRetry]);

  const session = useMemo(
    () =>
      rawSession
        ? normalizeStudentSession(
            mergeGuidedLearningSessionContent(rawSession, content)
          )
        : null,
    [rawSession, content]
  );

  const takeSeat = useCallback(
    async (
      classPeriod: string | null,
      claimClassIds: readonly string[]
    ): Promise<boolean> => {
      if (!rawSession || !hasPeriodAccess(rawSession) || !uid) return true;
      if (studentPreviewBlocksWrite()) return true;
      const keys = studentPeriodKeys(rawSession, claimClassIds, classPeriod);
      const key = pickPeriodKey(rawSession, keys, getServerNow());
      if (!key) return false;
      await setDoc(doc(db, GL_SESSIONS_COLLECTION, sessionId, 'seats', uid), {
        classId: key,
      });
      setPeriodKeys([key]);
      setContentRetry((n) => n + 1);
      return true;
    },
    [rawSession, sessionId, uid]
  );

  const submitResponse = useCallback(
    async (
      response: GuidedLearningResponse,
      opts?: { exists?: boolean }
    ): Promise<void> => {
      if (studentPreviewBlocksWrite()) return;
      const ref = doc(
        db,
        GL_SESSIONS_COLLECTION,
        sessionId,
        'responses',
        response.studentAnonymousId
      );
      if (!opts?.exists) {
        await setDoc(ref, { ...response, completedAt: null });
        if (response.completedAt === null) return;
      }
      await setDoc(
        ref,
        {
          answers: response.answers,
          ...(response.completedAt !== null
            ? { completedAt: response.completedAt }
            : {}),
        },
        { merge: true }
      );
    },
    [sessionId]
  );

  return {
    session,
    loading,
    error,
    submitResponse,
    periodKeys,
    contentPending: inContent && !content,
    takeSeat,
  };
};
