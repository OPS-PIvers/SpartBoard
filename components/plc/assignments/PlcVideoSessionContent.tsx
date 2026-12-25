import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { doc, getDoc } from 'firebase/firestore';
import { AlertTriangle } from 'lucide-react';
import type { VideoActivitySession } from '@/types';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { markVideoRunClosed } from '@/components/widgets/VideoActivityWidget/videoActivityLifecycle';
import { useDashboard } from '@/context/useDashboard';
import { useVideoActivitySessionTeacher } from '@/hooks/useVideoActivitySession';
import { useVideoActivityGradedResponses } from '@/hooks/useVideoActivityGradedResponses';
import { useVideoActivityAssignments } from '@/hooks/useVideoActivityAssignments';
import { logError } from '@/utils/logError';
import { videoAssignmentTitles } from '@/utils/gradebook/gradebookModel';
import { isLiveVideoActivitySession } from '@/utils/videoActivityLive';
import { VideoActivityLiveMonitor } from '@/components/widgets/VideoActivityWidget/components/VideoActivityLiveMonitor';
import { Results } from '@/components/widgets/VideoActivityWidget/components/Results';
import { Spinner } from '@/components/common/Spinner';
import { resultsClassName } from '@/components/common/library/assigned/resultsClass';
import type { ResultsClass } from '@/utils/gradebook/resultsView';

const SESSIONS_COLLECTION = 'video_activity_sessions';

interface PlcVideoSessionContentProps {
  assignmentId: string;
  view: 'monitor' | 'results';
  gradeStudentUid?: string;
  initialClass?: ResultsClass | null;
  onClose: () => void;
}

export const PlcVideoSessionContent: React.FC<PlcVideoSessionContentProps> = ({
  assignmentId,
  view,
  gradeStudentUid,
  initialClass,
  onClose,
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const uid = user?.uid;
  const { addToast } = useDashboard();
  const {
    assignments,
    loading: assignmentsLoading,
    pauseAssignment,
    resumeAssignment,
    deactivateAssignment,
  } = useVideoActivityAssignments(user?.uid);
  const {
    responses: ownResponses,
    liveSession,
    subscribeToSession,
    unsubscribeFromSession,
    unlockStudentAttempt,
    error: listenerError,
  } = useVideoActivitySessionTeacher();
  const responses = useVideoActivityGradedResponses(
    liveSession?.id,
    ownResponses
  );

  const assignment = useMemo(
    () => assignments.find((a) => a.id === assignmentId) ?? null,
    [assignments, assignmentId]
  );

  const [session, setSession] = useState<VideoActivitySession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sessionMissing, setSessionMissing] = useState(false);
  const fetchAttemptRef = useRef(0);

  const [prevAssignmentId, setPrevAssignmentId] = useState(assignmentId);
  if (assignmentId !== prevAssignmentId) {
    setPrevAssignmentId(assignmentId);
    setSession(null);
    setLoadError(null);
    setSessionMissing(false);
  }

  useEffect(() => {
    const myAttempt = ++fetchAttemptRef.current;

    void getDoc(doc(db, SESSIONS_COLLECTION, assignmentId))
      .then((snap) => {
        if (myAttempt !== fetchAttemptRef.current) return;
        if (!snap.exists()) {
          setSessionMissing(true);
          return;
        }
        setSession(snap.data() as VideoActivitySession);
      })
      .catch((err) => {
        if (myAttempt !== fetchAttemptRef.current) return;
        logError('PlcVideoSessionContent.loadSession', err, { assignmentId });
        setLoadError(
          t('plcDashboard.assignmentSession.videoLoadFailed', {
            defaultValue: 'Could not load this video activity session.',
          })
        );
      });

    subscribeToSession(assignmentId);
    return () => {
      unsubscribeFromSession();
    };
  }, [assignmentId, subscribeToSession, unsubscribeFromSession, t]);

  const sessionForView =
    liveSession && liveSession.id === assignmentId ? liveSession : session;

  const handleEnd = useCallback(async () => {
    try {
      await deactivateAssignment(assignmentId);
      if (uid)
        await markVideoRunClosed(uid, assignmentId).catch((err: unknown) =>
          console.error('Close mark failed', err)
        );
      addToast(
        t('plcDashboard.assignmentSession.videoEnded', {
          defaultValue: 'Assignment ended.',
        }),
        'success'
      );
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : t('plcDashboard.assignmentSession.videoEndFailed', {
              defaultValue: 'Failed to end assignment.',
            }),
        'error'
      );
      return;
    }
    onClose();
  }, [deactivateAssignment, assignmentId, addToast, t, onClose, uid]);

  const handlePause = useCallback(async () => {
    try {
      await pauseAssignment(assignmentId);
      addToast(
        t('plcDashboard.assignmentSession.paused', {
          defaultValue: 'Assignment paused.',
        }),
        'success'
      );
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : t('plcDashboard.assignmentSession.videoPauseFailed', {
              defaultValue: 'Failed to pause assignment.',
            }),
        'error'
      );
    }
  }, [pauseAssignment, assignmentId, addToast, t]);

  const handleResume = useCallback(async () => {
    try {
      await resumeAssignment(assignmentId);
      addToast(
        t('plcDashboard.assignmentSession.resumed', {
          defaultValue: 'Assignment resumed.',
        }),
        'success'
      );
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : t('plcDashboard.assignmentSession.videoResumeFailed', {
              defaultValue: 'Failed to resume assignment.',
            }),
        'error'
      );
    }
  }, [resumeAssignment, assignmentId, addToast, t]);

  const notFound = !assignmentsLoading && !assignment && sessionMissing;

  const errorMessage =
    loadError ??
    (listenerError
      ? t('plcDashboard.assignmentSession.videoLoadFailed', {
          defaultValue: 'Could not load this video activity session.',
        })
      : null);

  const sessionUnavailable =
    sessionMissing && !errorMessage && !notFound && !!assignment;

  if (notFound) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center text-center gap-3 px-6 text-slate-600">
        <AlertTriangle className="w-8 h-8 text-amber-500" />
        <p className="font-bold text-brand-blue-dark">
          {t('plcDashboard.assignmentSession.notFoundTitle', {
            defaultValue: 'Assignment unavailable',
          })}
        </p>
        <p className="text-sm text-slate-500 max-w-md">
          {t('plcDashboard.assignmentSession.notFoundBody', {
            defaultValue: 'It may have been deleted.',
          })}
        </p>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center text-center gap-3 px-6 text-slate-600">
        <AlertTriangle className="w-8 h-8 text-amber-500" />
        <p className="font-bold text-brand-blue-dark">{errorMessage}</p>
      </div>
    );
  }

  if (sessionUnavailable) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center text-center gap-3 px-6 text-slate-600">
        <AlertTriangle className="w-8 h-8 text-amber-500" />
        <p className="font-bold text-brand-blue-dark">
          {t('plcDashboard.assignmentSession.videoSessionUnavailableTitle', {
            defaultValue: 'Session not available',
          })}
        </p>
        <p className="text-sm text-slate-500 max-w-md">
          {t('plcDashboard.assignmentSession.videoSessionUnavailableBody', {
            defaultValue:
              'This assignment has no live session. It may not have started yet.',
          })}
        </p>
      </div>
    );
  }

  if (!sessionForView) {
    return (
      <div
        role="status"
        className="h-full w-full flex flex-col items-center justify-center gap-3 text-slate-500"
      >
        <Spinner size="lg" />
        <span className="text-sm">
          {t('plcDashboard.assignmentSession.loading', {
            defaultValue: 'Loading…',
          })}
        </span>
      </div>
    );
  }

  if (view === 'monitor') {
    const isLive = isLiveVideoActivitySession(sessionForView);
    return (
      <VideoActivityLiveMonitor
        session={sessionForView}
        responses={responses}
        onEnd={handleEnd}
        onPause={isLive ? undefined : handlePause}
        onResume={isLive ? undefined : handleResume}
        onUnlockStudent={unlockStudentAttempt}
        onBack={onClose}
      />
    );
  }

  return (
    <Results
      session={sessionForView}
      title={videoAssignmentTitles(assignments).get(assignmentId)}
      responses={responses}
      plc={assignment?.plc}
      gradeStudentUid={gradeStudentUid}
      initialClass={resultsClassName(initialClass?.key ?? null, sessionForView)}
      onBack={onClose}
    />
  );
};
