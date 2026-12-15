/**
 * useMiniAppSession — teacher hook for managing persistent MiniApp assignment sessions.
 *
 * Firestore structure:
 *   /mini_app_sessions/{sessionId}  — MiniAppSession
 *
 * Students access sessions via the `/miniapp/{sessionId}` route.
 * Teachers create, list, rename, and end sessions here.
 */

import { withVerifiedClassesRetry } from '@/utils/verifiedClassesRefresh';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  doc,
  collection,
  setDoc,
  onSnapshot,
  updateDoc,
  writeBatch,
  Unsubscribe,
  query,
  where,
  orderBy,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  AssignmentAudience,
  AssignmentMode,
  MiniAppAnswerKey,
  MiniAppItem,
  MiniAppSession,
} from '@/types';
import type { WorkKind } from '@/utils/gradebook/gradebookCore';
import { audienceSessionFields } from '@/utils/staffAudience';
import { normalizeMiniAppSession } from '@/utils/miniAppNormalize';
import {
  MA_CONTENT_COLLECTION,
  MA_CONTENT_DOC,
  type MiniAppSessionContent,
} from '@/utils/miniAppSessionContent';
import { useSandboxedMiniAppSession } from './useTourSandboxed';

const SESSIONS_COLLECTION = 'mini_app_sessions';

export interface CreateMiniAppSessionOptions {
  /**
   * ClassLink `sourcedId`s for the student SSO gate. Derived upstream from
   * the targeted rosters' `classlinkClassId` metadata. Empty when all
   * targeted rosters are locally created — the rules' `passesStudentClassGateList`
   * treats the empty list as "open to any student-role user," which matches
   * today's behavior for the MiniApp session collection.
   */
  classIds?: string[];
  /** Roster IDs backing this session (unified targeting). */
  rosterIds?: string[];
  /**
   * Frozen at creation from the org-wide `assignment-modes` admin setting.
   * Defaults to `'submissions'`. The session's `submissionsEnabled` field
   * (which the iframe runner reads) is derived from this — the two fields
   * can never diverge because callers don't pass `submissionsEnabled` directly.
   */
  mode?: AssignmentMode;
  /** M17 B3 — assignment-level open/close window (spec Decision 5). Absent = always open. */
  openAt?: number | null;
  closeAt?: number | null;
  /** M17 B3 — display-only due date within the open/close window. Must reach
   *  the session doc (not just the teacher's archive row) so class-wide
   *  students see it on /my-assignments, which reads the session, not the
   *  archive. */
  dueAt?: number | null;
  /** Each class's own due date by class id. */
  dueAtByClassId?: Record<string, number>;
  /** Submissions Enabled or Study Resource; absent keeps the kind default. */
  workKind?: WorkKind;
  /** The teacher archive's assignment id, also used as the session id. */
  assignmentId?: string;
  /** Per-period gate; the app then moves to `content/app`. */
  periodGate?: Pick<MiniAppSession, 'accessMode' | 'periodAccess'>;
  audience?: AssignmentAudience;
  /** Mini App results v2 (MINI_APP_RESULTS.md D6, D8, D9); ignored unless mode is submissions. */
  results?: {
    attemptLimit: number | null;
    showCorrectAnswers: boolean;
    key: MiniAppAnswerKey | null;
  };
}

export interface UseMiniAppSessionTeacherResult {
  /** Create a session for an app and return the sessionId (used as the share link). */
  createSession: (
    app: MiniAppItem,
    teacherUid: string,
    assignmentName: string,
    options?: CreateMiniAppSessionOptions
  ) => Promise<string>;
  /** Sessions created by this teacher for the currently subscribed app. */
  sessions: MiniAppSession[];
  sessionsLoading: boolean;
  /** Subscribe to all sessions for a specific app by this teacher. Cleans up any previous listener. */
  subscribeToAppSessions: (appId: string, teacherUid: string) => void;
  /** Unsubscribe from the current session list listener. */
  unsubscribeFromAppSessions: () => void;
  /** Rename a session. */
  renameSession: (sessionId: string, assignmentName: string) => Promise<void>;
  /** End a session so the share link shows "session ended" to students. */
  endSession: (sessionId: string) => Promise<void>;
}

export const useMiniAppSessionTeacher = (): UseMiniAppSessionTeacherResult => {
  const [sessions, setSessions] = useState<MiniAppSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const sessionsUnsubRef = useRef<Unsubscribe | null>(null);

  const createSession = useCallback(
    async (
      app: MiniAppItem,
      teacherUid: string,
      assignmentName: string,
      options?: CreateMiniAppSessionOptions
    ): Promise<string> => {
      const sessionId = options?.assignmentId ?? crypto.randomUUID();
      const trimmedName = assignmentName.trim();
      const cleanedClassIds = (options?.classIds ?? []).filter(
        (c): c is string => typeof c === 'string' && c.length > 0
      );
      const cleanedRosterIds = (options?.rosterIds ?? []).filter(
        (r): r is string => typeof r === 'string' && r.length > 0
      );
      const mode: AssignmentMode = options?.mode ?? 'submissions';
      // Derived from `mode` so the two fields can never diverge. The iframe
      // runner still reads `submissionsEnabled` to decide whether to show
      // its Submit button, and the Firestore rule uses it as a secondary
      // gate alongside the `mode` check.
      const submissionsEnabled = mode === 'submissions';
      const inContent = !!options?.periodGate?.periodAccess;
      const results = mode === 'submissions' ? options?.results : undefined;

      const session: MiniAppSession = {
        id: sessionId,
        appId: app.id,
        appTitle: app.title,
        appHtml: inContent ? '' : app.html,
        ...(!inContent && app.htmlFile ? { appHtmlFile: app.htmlFile } : {}),
        ...(inContent
          ? {
              appInContent: true,
              accessMode: options?.periodGate?.accessMode,
              periodAccess: options?.periodGate?.periodAccess,
            }
          : {}),
        teacherUid,
        assignmentName:
          trimmedName.length > 0
            ? trimmedName
            : `${app.title} — ${new Date().toLocaleString()}`,
        status: 'active',
        createdAt: Date.now(),
        ...(cleanedClassIds.length > 0 ? { classIds: cleanedClassIds } : {}),
        ...(cleanedRosterIds.length > 0 ? { rosterIds: cleanedRosterIds } : {}),
        submissionsEnabled,
        mode,
        // `individualTargeting` is written only by `setAssignmentTargetsV1`
        // (§2a ordering guarantee: flag before pointer docs), never here.
        ...(options?.openAt != null ? { openAt: options.openAt } : {}),
        ...(options?.closeAt != null ? { closeAt: options.closeAt } : {}),
        ...(options?.dueAt != null ? { dueAt: options.dueAt } : {}),
        ...(options?.dueAtByClassId
          ? { dueAtByClassId: options.dueAtByClassId }
          : {}),
        ...(options?.workKind ? { workKind: options.workKind } : {}),
        ...(options?.assignmentId
          ? { assignmentId: options.assignmentId }
          : {}),
        ...audienceSessionFields(options?.audience),
        ...(results
          ? {
              resultsVersion: 2 as const,
              attemptLimit: results.attemptLimit,
              showCorrectAnswers: results.showCorrectAnswers,
              ...(results.showCorrectAnswers
                ? {}
                : { summaryHidden: true as const }),
              ...(app.manifest ? { manifest: app.manifest } : {}),
            }
          : {}),
      };

      const sessionRef = doc(db, SESSIONS_COLLECTION, sessionId);
      const stamped = { ...session, ...(await sessionDistrictStamp()) };
      const key = results?.key ?? null;
      // A fresh batch per try: a refused class refreshes the verified list and retries once.
      const write = (): Promise<void> => {
        if (!inContent && !key) return setDoc(sessionRef, stamped);
        // One batch: the content and key rules check the session's teacher via getAfter.
        const batch = writeBatch(db).set(sessionRef, stamped);
        if (inContent)
          batch.set(
            doc(
              db,
              SESSIONS_COLLECTION,
              sessionId,
              MA_CONTENT_COLLECTION,
              MA_CONTENT_DOC
            ),
            {
              appHtml: app.html,
              ...(app.htmlFile ? { appHtmlFile: app.htmlFile } : {}),
            } satisfies MiniAppSessionContent
          );
        if (key)
          batch.set(
            doc(db, SESSIONS_COLLECTION, sessionId, 'private', 'key'),
            key
          );
        return batch.commit();
      };
      await withVerifiedClassesRetry(
        teacherUid,
        cleanedClassIds.length > 0,
        write
      );
      return sessionId;
    },
    []
  );

  const subscribeToAppSessions = useCallback(
    (appId: string, teacherUid: string) => {
      if (sessionsUnsubRef.current) {
        sessionsUnsubRef.current();
        sessionsUnsubRef.current = null;
      }

      setSessionsLoading(true);
      sessionsUnsubRef.current = onSnapshot(
        query(
          collection(db, SESSIONS_COLLECTION),
          where('appId', '==', appId),
          where('teacherUid', '==', teacherUid),
          orderBy('createdAt', 'desc')
        ),
        (snap) => {
          setSessions(
            snap.docs.map((sessionDoc) => {
              const data = sessionDoc.data() as Partial<MiniAppSession>;
              return normalizeMiniAppSession(sessionDoc.id, data);
            })
          );
          setSessionsLoading(false);
        },
        (err) => {
          console.error('[useMiniAppSessionTeacher] Session list error:', err);
          setSessions([]);
          setSessionsLoading(false);
        }
      );
    },
    []
  );

  const unsubscribeFromAppSessions = useCallback(() => {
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
    await updateDoc(doc(db, SESSIONS_COLLECTION, sessionId), {
      status: 'ended',
      endedAt: Date.now(),
    });
  }, []);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (sessionsUnsubRef.current) {
        sessionsUnsubRef.current();
        sessionsUnsubRef.current = null;
      }
    };
  }, []);

  return useSandboxedMiniAppSession({
    createSession,
    sessions,
    sessionsLoading,
    subscribeToAppSessions,
    unsubscribeFromAppSessions,
    renameSession,
    endSession,
  });
};
