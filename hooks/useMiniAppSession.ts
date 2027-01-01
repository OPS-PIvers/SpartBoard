import { withVerifiedClassesRetry } from '@/utils/verifiedClassesRefresh';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { withIssuedClassIds } from '@/utils/sessionClassIds';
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
import type { WorkKind } from '@/functions/src/shared/gradebookCore';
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
  classIds?: string[];
  rosterIds?: string[];
  mode?: AssignmentMode;
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  dueAtByClassId?: Record<string, number>;
  workKind?: WorkKind;
  assignmentId?: string;
  periodGate?: Pick<MiniAppSession, 'accessMode' | 'periodAccess'>;
  audience?: AssignmentAudience;
  results?: {
    attemptLimit: number | null;
    showCorrectAnswers: boolean;
    key: MiniAppAnswerKey | null;
  };
}

export interface UseMiniAppSessionTeacherResult {
  createSession: (
    app: MiniAppItem,
    teacherUid: string,
    assignmentName: string,
    options?: CreateMiniAppSessionOptions
  ) => Promise<string>;
  sessions: MiniAppSession[];
  sessionsLoading: boolean;
  subscribeToAppSessions: (appId: string, teacherUid: string) => void;
  unsubscribeFromAppSessions: () => void;
  renameSession: (sessionId: string, assignmentName: string) => Promise<void>;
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
      const stamped = {
        ...(await withIssuedClassIds(session)),
        ...(await sessionDistrictStamp()),
      };
      const key = results?.key ?? null;
      const write = (): Promise<void> => {
        if (!inContent && !key) return setDoc(sessionRef, stamped);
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
