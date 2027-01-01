import { useStudentPause } from '@/hooks/useStudentPause';
import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  getDocs,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';

import { db } from '@/config/firebase';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import type {
  MiniAppBestAttempt,
  MiniAppSession,
  QuizResultsOverride,
  StaffResponseFields,
} from '@/types';
import { staffResultsLabel } from '@/utils/staffAudience';
import {
  MiniAppResultsView,
  type MiniAppAttemptView,
} from './MiniAppResultsView';
import { exportMiniAppResults } from '@/utils/miniAppResultsExport';
import { setMiniAppStudentResults } from '@/utils/miniAppResults';
import type { StudentResultsActions } from '@/components/widgets/QuizWidget/components/results/studentResultsSelection';
import { EXTEND_MS, usePeriodAccess } from '@/hooks/usePeriodAccess';
import { usePeriodRunner } from '@/hooks/usePeriodRunner';
import { hasPeriodAccess } from '@/utils/periodAccess';
import { resumePassUntil } from '@/utils/perClassConversion';
import { getServerNow } from '@/utils/serverTime';
import { PeriodAccessStrip } from '@/components/widgets/QuizWidget/components/monitor/PeriodAccessStrip';
import { ClassPicker } from '@/components/widgets/QuizWidget/components/monitor/PeriodBar';
import { tourTypeAttr } from '@/config/tourAnchors';
import { miniAppClasses, resolvableClass } from '../utils/miniAppClasses';
import { unnamedStudentNames } from '../utils/miniAppStudentNames';
import { MiniAppSubmissionsMonitor } from './MiniAppSubmissionsMonitor';
import { savedAttempts } from '@/components/widgets/QuizWidget/components/monitor/deleteAttemptMenu';
import { useDeleteMiniAppAttempt } from '../hooks/useDeleteMiniAppAttempt';
import { Spinner } from '@/components/common/Spinner';

interface SubmissionRow extends StaffResponseFields {
  id: string;
  submittedAt: number;
  payload: unknown;
  attemptCount?: number;
  deletedAttempts?: number[];
  best?: MiniAppBestAttempt | null;
  lastSubmittedAt?: number;
  resultsOverride?: QuizResultsOverride;
}

interface SubmissionsModalProps {
  sessionId: string;
  assignmentName: string;
  classIds?: string[];
  session: MiniAppSession;
  view?: 'monitor' | 'results';
  onClose: () => void;
  initialClass?: string | null;
}

export const SubmissionsModal: React.FC<SubmissionsModalProps> = ({
  sessionId,
  assignmentName,
  classIds,
  session,
  view = 'results',
  onClose,
  initialClass,
}) => {
  const {
    user,
    orgId,
    ensureGoogleScope,
    refreshGoogleToken,
    isExternalUser,
    canAccessFeature,
  } = useAuth();
  const { rosters, addToast } = useDashboard();
  const perPeriod = hasPeriodAccess(session) && session.status === 'active';
  const periodActions = usePeriodAccess(
    perPeriod ? session : null,
    {
      sessionCollection: 'mini_app_sessions',
      assignmentCollection: 'miniapp_assignments',
      refreshIdle: false,
      assignmentId: session.assignmentId,
    },
    rosters
  );
  const runPeriod = usePeriodRunner('MiniAppSubmissionsModal.periodAccess');
  const handlePause = useStudentPause({
    sessionCollection: 'mini_app_sessions',
    session,
    letIn: perPeriod ? periodActions.letIn : undefined,
    logTag: 'MiniAppSubmissionsModal',
  });
  const pauseOn =
    canAccessFeature('student-let-in') && session.status !== 'ended';
  const deleteAttempt = useDeleteMiniAppAttempt(session);
  const canDeleteAttempt =
    canAccessFeature('mini-app-delete-attempt') &&
    user?.uid === session.teacherUid;
  const {
    byAssignmentPseudonym: rosterNames,
    loading: namesLoading,
    error: namesError,
    studentUidByAssignmentPseudonym,
  } = useAssignmentPseudonymsMulti(sessionId, classIds ?? null, orgId);
  const [allSubmissions, setSubmissions] = useState<SubmissionRow[]>([]);
  const byAssignmentPseudonym = useMemo(() => {
    const staff = allSubmissions.filter((s) => s.staffEmail);
    if (staff.length === 0) return rosterNames;
    const merged = new Map(rosterNames);
    for (const s of staff) {
      merged.set(s.id, {
        givenName: staffResultsLabel(s) ?? '',
        familyName: '',
      });
    }
    return merged;
  }, [allSubmissions, rosterNames]);
  const removedClassIds = session.removedClasses?.classIds ?? null;
  const removedNames = useAssignmentPseudonymsMulti(
    removedClassIds?.length ? sessionId : null,
    removedClassIds,
    orgId
  );
  const submissions = useMemo(() => {
    const removed = removedNames.byAssignmentPseudonym;
    if (removed.size === 0 || namesLoading || namesError) return allSubmissions;
    return allSubmissions.filter(
      (s) => !removed.has(s.id) || byAssignmentPseudonym.has(s.id)
    );
  }, [
    allSubmissions,
    removedNames.byAssignmentPseudonym,
    byAssignmentPseudonym,
    namesLoading,
    namesError,
  ]);
  const [listLoading, setLoading] = useState(true);
  const loading =
    listLoading ||
    (!!removedClassIds?.length && (removedNames.loading || namesLoading));
  const [error, setError] = useState<string | null>(null);
  const isV2 = session.resultsVersion === 2;
  const [pickedClass, setPickedClass] = useState(initialClass ?? '');
  const classes = miniAppClasses(
    session,
    rosters,
    session.periodAccess,
    orgId
  ).filter((c) => resolvableClass(c.key));
  const shownClass = classes.some((c) => c.key === pickedClass)
    ? pickedClass
    : '';
  const classNames = useAssignmentPseudonymsMulti(
    shownClass ? sessionId : null,
    shownClass ? [shownClass] : null,
    orgId
  );
  const shownSubmissions =
    shownClass && !classNames.error
      ? submissions.filter((s) => classNames.byAssignmentPseudonym.has(s.id))
      : submissions;

  useEffect(() => {
    const q = query(
      collection(db, 'mini_app_sessions', sessionId, 'submissions'),
      orderBy('submittedAt', 'desc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setSubmissions(
          snap.docs.map((d) => {
            const data = d.data() as Partial<SubmissionRow>;
            return {
              id: d.id,
              submittedAt:
                typeof data.submittedAt === 'number' ? data.submittedAt : 0,
              payload: data.payload,
              attemptCount:
                typeof data.attemptCount === 'number' ? data.attemptCount : 0,
              deletedAttempts: data.deletedAttempts ?? [],
              best: data.best ?? null,
              lastSubmittedAt:
                typeof data.lastSubmittedAt === 'number'
                  ? data.lastSubmittedAt
                  : undefined,
              ...(data.resultsOverride
                ? { resultsOverride: data.resultsOverride }
                : {}),
              ...(typeof data.staffEmail === 'string'
                ? { staffEmail: data.staffEmail, staffName: data.staffName }
                : {}),
            };
          })
        );
        setLoading(false);
      },
      (err) => {
        const code =
          err &&
          typeof err === 'object' &&
          'code' in err &&
          typeof (err as { code?: unknown }).code === 'string'
            ? (err as { code: string }).code
            : 'unknown';
        console.error('[SubmissionsModal] Failed to load submissions:', code);
        setError('Could not load submissions.');
        setLoading(false);
      }
    );
    return unsub;
  }, [sessionId]);

  const studentResultsActions: StudentResultsActions = {
    publish: (keys, visibility, expiresAt) =>
      setMiniAppStudentResults({
        sessionId,
        keys,
        action: 'show',
        visibility,
        expiresAt,
      }),
    hide: async (keys) => {
      await setMiniAppStudentResults({ sessionId, keys, action: 'hide' });
    },
    clear: async (keys) => {
      await setMiniAppStudentResults({ sessionId, keys, action: 'clear' });
    },
  };

  const nameOf = unnamedStudentNames(
    submissions.map((s) => s.id),
    byAssignmentPseudonym
  );

  const periodControls =
    perPeriod && session.periodAccess ? (
      <PeriodAccessStrip
        periodAccess={session.periodAccess}
        onStart={(key) => runPeriod(() => periodActions.startPeriod(key))}
        onPause={(key) => runPeriod(() => periodActions.pausePeriod(key))}
        onExtend={(key, by) =>
          runPeriod(() => periodActions.extendPeriod(key, by))
        }
        extendMs={EXTEND_MS}
      />
    ) : undefined;

  if (!isV2 || view === 'monitor') {
    return (
      <MiniAppSubmissionsMonitor
        session={session}
        assignmentName={assignmentName}
        submissions={submissions.map((s) => ({
          id: s.id,
          submittedAt: s.submittedAt,
          payload: s.payload,
          best: s.best ?? null,
          attempts: savedAttempts(s.attemptCount ?? 0, s.deletedAttempts),
        }))}
        loading={loading}
        error={error}
        names={byAssignmentPseudonym}
        namesLoading={namesLoading}
        namesError={!!namesError}
        periodActions={perPeriod ? periodActions : undefined}
        initialClass={initialClass}
        orgId={orgId}
        onClose={onClose}
        uidOf={(id) => studentUidByAssignmentPseudonym?.get(id) ?? null}
        onPause={
          pauseOn
            ? (uid, paused, classId) => void handlePause(uid, paused, classId)
            : undefined
        }
        onLetIn={
          pauseOn && perPeriod
            ? (uid) =>
                void runPeriod(() =>
                  periodActions.letIn(uid, resumePassUntil(getServerNow()))
                )
            : undefined
        }
        onDeleteAttempt={
          canDeleteAttempt
            ? (id, attempt, attempts) =>
                void deleteAttempt(id, attempt, attempts)
            : undefined
        }
      />
    );
  }

  return (
    <div className="absolute inset-0 z-overlay bg-white">
      {error ? (
        <p className="p-4 text-sm text-brand-red-primary font-medium">
          {error}
        </p>
      ) : loading || (!!shownClass && classNames.loading) ? (
        <div className="h-full flex items-center justify-center text-brand-blue-primary">
          <Spinner size="md" />
        </div>
      ) : (
        <MiniAppResultsView
          title={assignmentName}
          rows={shownSubmissions.map((s) => ({
            id: s.id,
            name: nameOf(s.id),
            attemptCount: s.attemptCount ?? 0,
            best: s.best ?? null,
            lastSubmittedAt: s.lastSubmittedAt ?? s.submittedAt,
            doneOnly: !s.attemptCount && isDoneOnly(s.payload),
            ...(!s.attemptCount && !isDoneOnly(s.payload)
              ? { legacyPayload: s.payload }
              : {}),
          }))}
          questions={session.manifest?.questions ?? []}
          attemptLimit={
            typeof session.attemptLimit === 'number'
              ? session.attemptLimit
              : null
          }
          loadAttempts={(rowId) => loadAttempts(sessionId, rowId)}
          onBack={onClose}
          uid={user?.uid}
          onExport={
            isExternalUser
              ? undefined
              : async () => {
                  const token = await ensureGoogleScope('drive.file', {
                    interactive: true,
                  });
                  if (!token)
                    throw new Error(
                      'Google Drive access is required to export. Please sign out and sign in again.'
                    );
                  return exportMiniAppResults(
                    token,
                    assignmentName,
                    submissions.map((s) => ({
                      id: s.id,
                      best: s.best ?? null,
                      lastSubmittedAt: s.lastSubmittedAt ?? s.submittedAt,
                      staffEmail: s.staffEmail,
                      staffName: s.staffName,
                    })),
                    session.manifest?.questions ?? [],
                    byAssignmentPseudonym,
                    refreshGoogleToken
                  );
                }
          }
          periodControls={periodControls}
          classControls={
            classes.length > 1 ? (
              <ClassPicker
                names={classes.map((c) => c.key)}
                labelFor={(key) =>
                  classes.find((c) => c.key === key)?.label ?? key
                }
                selected={classNames.error ? '' : shownClass}
                onSelect={setPickedClass}
                status={session.status === 'ended' ? 'ended' : 'active'}
                periodAccess={session.periodAccess}
                selectAnchor={tourTypeAttr(
                  'mini-app.results-class-picker',
                  'miniApp'
                )}
              />
            ) : undefined
          }
          studentResults={
            session.status === 'ended'
              ? {
                  actions: studentResultsActions,
                  classVisibility: session.scoreVisibility ?? 'none',
                  overrideFor: (id) =>
                    submissions.find((s) => s.id === id)?.resultsOverride,
                  addToast,
                }
              : undefined
          }
        />
      )}
    </div>
  );
};

const isDoneOnly = (payload: unknown): boolean =>
  typeof payload === 'object' &&
  payload !== null &&
  Object.keys(payload).length === 1 &&
  (payload as { completed?: unknown }).completed === true;

function toItem(raw: unknown): NonNullable<MiniAppAttemptView['items']>[0] {
  const it = (raw ?? {}) as Record<string, unknown>;
  return {
    id: typeof it.id === 'string' ? it.id : '',
    answer: it.answer,
    correct: typeof it.correct === 'boolean' ? it.correct : null,
    earned: typeof it.earned === 'number' ? it.earned : 0,
    points: typeof it.points === 'number' ? it.points : 0,
  };
}

async function loadAttempts(
  sessionId: string,
  rowId: string
): Promise<MiniAppAttemptView[]> {
  const snap = await getDocs(
    query(
      collection(
        db,
        'mini_app_sessions',
        sessionId,
        'submissions',
        rowId,
        'attempts'
      ),
      orderBy('attemptNo', 'asc')
    )
  );
  return snap.docs.map((d) => {
    const a = d.data() as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
    return {
      attemptNo: num(a.attemptNo) ?? 0,
      submittedAt: num(a.submittedAt) ?? 0,
      score: num(a.score),
      maxScore: num(a.maxScore),
      gradedBy:
        a.gradedBy === 'server' || a.gradedBy === 'app' ? a.gradedBy : null,
      ...(Array.isArray(a.items) ? { items: a.items.map(toItem) } : {}),
      ...(a.kind === 'legacy' ? { rawPayload: a.payload } : {}),
    };
  });
}
