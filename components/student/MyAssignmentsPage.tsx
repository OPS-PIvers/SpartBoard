import { Button } from '@/components/common/Button';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, AlertTriangle, RefreshCw } from 'lucide-react';
import { useStudentAuth } from '@/context/useStudentAuth';
import { useStudentAssignments } from '@/hooks/useStudentAssignments';
import { useStudentClassDirectory } from '@/hooks/useStudentClassDirectory';
import { useStudentBellSchedules } from '@/hooks/useStudentBellSchedules';
import {
  pickClassInSession,
  sortClassesByBell,
} from '@/utils/studentClassOrder';
import { issuedClassId } from '@/utils/districtClassMatch';
import {
  directoryIdByIssuedId,
  withDirectoryClassIds,
} from '@/utils/studentClassLookup';
import { useStudentTurnIns } from '@/hooks/useStudentTurnIns';
import { useCourseLinkClass } from '@/hooks/useCourseLinkClass';
import { getServerNow, syncServerTime } from '@/utils/serverTime';
import { StudentPageShell } from './StudentPageShell';
import {
  useStudentFeatureOpen,
  useStudentGradebookEnabled,
} from '@/hooks/useStudentFeatureOpen';
import {
  myAssignmentsPath,
  parseMyAssignmentsPath,
  type StudentClassTab,
} from '@/utils/myAssignmentsPath';
import { StudentLandingV2 } from './landing/StudentLandingV2';
import type { LandingTab } from './landing/types';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { useStudentTabTitle } from '@/hooks/useStudentTabTitle';

const REFOCUS_RESELECT_MS = 10 * 60 * 1000;

const MyAssignmentsPage: React.FC = () => {
  const { classIds, pseudonymUid, firstName, signOut, pinLogin, orgId } =
    useStudentAuth();

  const [initialPath] = useState(() =>
    typeof window === 'undefined'
      ? parseMyAssignmentsPath('')
      : parseMyAssignmentsPath(window.location.pathname)
  );
  const courseLink = useCourseLinkClass(initialPath.courseLinkId, classIds);
  const directory = useStudentClassDirectory({ classIds, pseudonymUid });
  const bell = useStudentBellSchedules(true);
  const classes = useMemo(
    () => sortClassesByBell(directory.classes, bell.scheduleFor),
    [directory.classes, bell.scheduleFor]
  );
  const { loadState, assignments, hasErrors, hasClassErrors, retry } =
    useStudentAssignments({
      classIds,
      studentUid: pseudonymUid,
      pinLogin,
      orgId,
    });

  const directoryIds = useMemo(
    () =>
      directoryIdByIssuedId(
        directory.classes.map((c) => c.classId),
        classIds
      ),
    [directory.classes, classIds]
  );
  const landingAssignments = useMemo(
    () => withDirectoryClassIds(assignments, directoryIds),
    [assignments, directoryIds]
  );

  const turnIns = useStudentTurnIns(assignments, pseudonymUid);
  const [checksReady, setChecksReady] = useState(false);
  const loaded =
    courseLink.status !== 'loading' &&
    loadState !== 'loading' &&
    directory.status !== 'loading' &&
    bell.status !== 'loading';
  if (loaded && turnIns.settled && !checksReady) setChecksReady(true);
  useEffect(() => {
    if (!loaded || checksReady) return;
    const id = window.setTimeout(() => setChecksReady(true), 4000);
    return () => window.clearTimeout(id);
  }, [loaded, checksReady]);

  useEffect(() => {
    syncServerTime(pseudonymUid);
  }, [pseudonymUid]);

  const gradesEnabled = useStudentGradebookEnabled() && !pinLogin;
  const resultsOpen = useStudentFeatureOpen('student-results-overview');

  const [activeClassId, setActiveClassId] = useState<string | null>(
    initialPath.classId
  );
  const [landingTab, setLandingTab] = useState<LandingTab>(
    initialPath.tab === 'grades' ? 'completed' : 'assignments'
  );

  const [courseLinkPick, setCourseLinkPick] = useState<{
    done: boolean;
    classId: string | null;
  }>({ done: initialPath.courseLinkId === null, classId: null });
  const courseLinkDone = courseLinkPick.done;

  const [picked, setPicked] = useState(initialPath.classId !== null);
  if (!courseLinkDone && courseLink.status !== 'loading') {
    const classId = courseLink.status === 'found' ? courseLink.classId : null;
    setCourseLinkPick({ done: true, classId });
    if (classId) {
      setPicked(true);
      setActiveClassId(classId);
    }
  }
  const [linkNoticeOpen, setLinkNoticeOpen] = useState(true);
  const deadLink = linkNoticeOpen && courseLink.status === 'missing';
  const resolvedLink = initialPath.courseLinkId !== null && courseLinkDone;
  const linkPathClassId = gradesEnabled ? courseLinkPick.classId : null;
  useEffect(() => {
    if (!resolvedLink) return;
    window.history.replaceState(
      null,
      '',
      myAssignmentsPath(linkPathClassId, 'assignments')
    );
  }, [resolvedLink, linkPathClassId]);
  const [autoSelectDone, setAutoSelectDone] = useState(false);
  const autoSelectReady =
    directory.status === 'ready' && bell.status !== 'loading' && courseLinkDone;
  if (autoSelectReady && !autoSelectDone) {
    setAutoSelectDone(true);
    if (!picked) {
      setActiveClassId(
        pickClassInSession(classes, bell.scheduleFor, getServerNow())
      );
    }
  }
  const hiddenAtRef = useRef<number | null>(null);
  const reselectOnRefocus = !picked;
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        return;
      }
      const hiddenAt = hiddenAtRef.current;
      hiddenAtRef.current = null;
      if (!reselectOnRefocus || hiddenAt === null) return;
      if (Date.now() - hiddenAt <= REFOCUS_RESELECT_MS) return;
      setActiveClassId(
        pickClassInSession(classes, bell.scheduleFor, getServerNow())
      );
      setLandingTab('assignments');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [reselectOnRefocus, classes, bell.scheduleFor]);
  const syncPath = useCallback(
    (classId: string | null, tab: StudentClassTab) => {
      if (!gradesEnabled || typeof window === 'undefined') return;
      window.history.replaceState(null, '', myAssignmentsPath(classId, tab));
    },
    [gradesEnabled]
  );
  const handleLandingTabChange = useCallback(
    (tab: LandingTab) => {
      setLandingTab(tab);
      syncPath(activeClassId, tab === 'completed' ? 'grades' : 'assignments');
    },
    [activeClassId, syncPath]
  );
  const handleSelectClass = useCallback(
    (classId: string | null) => {
      setPicked(true);
      setLinkNoticeOpen(false);
      setActiveClassId(classId);
      setLandingTab('assignments');
      syncPath(classId, 'assignments');
    },
    [syncPath]
  );

  const activeDirectoryId = activeClassId
    ? (directoryIds.get(activeClassId) ?? null)
    : null;
  const activeIssuedId = activeDirectoryId
    ? issuedClassId(activeDirectoryId, classIds)
    : null;
  const effectiveClassId =
    activeIssuedId && classIds.includes(activeIssuedId)
      ? activeDirectoryId
      : null;

  const handleDone = useCallback(() => {
    void signOut();
  }, [signOut]);

  useStudentTabTitle('Assignments');

  if (!loaded) {
    return (
      <StudentPageShell onDone={handleDone}>
        <PageSkeleton layout="list" label="Loading your assignments…" />
      </StudentPageShell>
    );
  }

  if (directory.status === 'error') {
    return (
      <StudentPageShell onDone={handleDone}>
        <FullEmpty
          icon={AlertTriangle}
          title="We couldn't load your classes"
          body="Check your connection and try again."
          tone="error"
          action={{ label: 'Retry', onClick: directory.retry }}
        />
      </StudentPageShell>
    );
  }

  if (classIds.length === 0 || directory.classes.length === 0) {
    return (
      <StudentPageShell onDone={handleDone}>
        <FullEmpty
          icon={AlertCircle}
          title="You're not on a roster yet"
          body="If you just started at your school, ask a teacher to sync their roster."
        />
      </StudentPageShell>
    );
  }

  if (assignments.length === 0 && hasClassErrors) {
    return (
      <StudentPageShell onDone={handleDone}>
        <FullEmpty
          icon={AlertTriangle}
          title="We couldn't load your assignments"
          body="Something went wrong loading your assignments. Refresh and try again."
          tone="error"
          action={{ label: 'Try again', onClick: retry }}
        />
      </StudentPageShell>
    );
  }

  if (!checksReady) {
    return (
      <StudentPageShell onDone={handleDone}>
        <PageSkeleton layout="list" label="Loading your assignments…" />
      </StudentPageShell>
    );
  }

  return (
    <StudentLandingV2
      classes={classes}
      scheduleFor={bell.scheduleFor}
      assignments={landingAssignments}
      pseudonymUid={pseudonymUid}
      checks={turnIns.checks}
      recheck={turnIns.recheck}
      firstName={firstName}
      selectedClassId={effectiveClassId}
      issuedClassId={effectiveClassId ? activeIssuedId : null}
      onSelectClass={handleSelectClass}
      tab={landingTab}
      onTabChange={handleLandingTabChange}
      gradesEnabled={gradesEnabled}
      results={resultsOpen}
      onSignOut={handleDone}
      orgId={pinLogin ? null : orgId}
      notice={
        hasErrors || deadLink ? (
          <>
            {deadLink && <DeadClassLinkNotice />}
            {hasErrors && (
              <PartialFailureBanner onRetry={retry} className="mb-4" />
            )}
          </>
        ) : undefined
      }
    />
  );
};

const DeadClassLinkNotice: React.FC = () => {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="mb-4 rounded-2xl border border-slate-200 bg-white px-4 py-3"
    >
      <p className="text-sm font-semibold text-slate-800">
        {t('studentAssignment.deadLinkTitle')}
      </p>
      <p className="mt-0.5 text-xs text-slate-500">
        {t('studentAssignment.deadLinkBody')}
      </p>
    </div>
  );
};

const PartialFailureBanner: React.FC<{
  onRetry: () => void;
  className?: string;
}> = ({ onRetry, className }) => (
  <div
    role="alert"
    className={`flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm shadow-xs ${className ?? ''}`}
  >
    <AlertTriangle
      className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
      strokeWidth={2.25}
      aria-hidden="true"
    />
    <div className="min-w-0 flex-1">
      <p className="font-semibold text-amber-900">
        Some assignments couldn&apos;t be loaded.
      </p>
      <p className="text-amber-800/90">
        You&apos;re seeing what we could fetch. Try again to load the rest.
      </p>
    </div>
    <button
      type="button"
      onClick={onRetry}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-amber-800 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-2 focus-visible:ring-offset-amber-50"
    >
      <RefreshCw className="h-3.5 w-3.5" strokeWidth={2.5} />
      Try again
    </button>
  </div>
);

interface FullEmptyProps {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  title: string;
  body: string;
  tone?: 'soft' | 'error';
  action?: { label: string; onClick: () => void };
}

const FullEmpty: React.FC<FullEmptyProps> = ({
  icon: Icon,
  title,
  body,
  tone = 'soft',
  action,
}) => {
  const isSoft = tone === 'soft';
  return (
    <div className="flex min-h-[280px] flex-col items-center justify-center gap-4 px-6 py-12 text-center">
      <div
        className={`flex h-14 w-14 items-center justify-center rounded-2xl ${
          isSoft ? 'bg-slate-100' : 'bg-brand-red-primary/10'
        }`}
      >
        <Icon
          className={`h-7 w-7 ${isSoft ? 'text-slate-400' : 'text-brand-red-primary'}`}
          strokeWidth={2}
        />
      </div>
      <div className="max-w-sm space-y-1.5">
        <h3 className="text-base font-bold text-slate-800">{title}</h3>
        <p className="text-sm leading-relaxed text-slate-500">{body}</p>
      </div>
      {action && (
        <Button
          type="button"
          onClick={action.onClick}
          textCase="sentence"
          shape="xl"
        >
          <RefreshCw className="h-4 w-4" strokeWidth={2.25} />
          {action.label}
        </Button>
      )}
    </div>
  );
};

export { MyAssignmentsPage };
