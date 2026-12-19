import { Button } from '@/components/common/Button';
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { SubProfileToolbar } from './SubProfileToolbar';
import { teacherCardAccent, teacherInitials } from './subsView';
import { useSubstituteShare } from '@/hooks/useSubstituteShares';
import { useSubstituteRosters } from '@/hooks/useSubstituteRosters';
import { SubsDashboardProvider } from './SubsDashboardProvider';
import { useSubsControl } from './SubsControlContext';
import { SubBoardCanvas } from './SubBoardCanvas';
import { SubRosterPrompt } from './SubRosterPrompt';
import { GroupReminderHost } from '@/components/groupReminders/GroupReminderHost';
import { useAuth } from '@/context/useAuth';
import { tourAttr } from '@/config/tourAnchors';
import { SubsHelpButton } from './tours/SubsHelpButton';
import type { SubstituteShareDoc } from '@/hooks/useSubstituteShares';
import { PageLoader } from '@/components/common/PageLoader';

interface SubBoardScreenProps {
  shareId: string;
  buildingId: string;
  onBackToDirectory: () => void;
  onChangeBuilding: () => void;
}

export const SubBoardScreen: React.FC<SubBoardScreenProps> = ({
  shareId,
  buildingId,
  onBackToDirectory,
  onChangeBuilding,
}) => {
  const { share, loading, error, permissionDeniedLikelyExpired } =
    useSubstituteShare(shareId, buildingId);
  const rosterState = useSubstituteRosters(share?.sharedRosters);
  const [expired, setExpired] = useState(false);
  const isExpired = expired || permissionDeniedLikelyExpired;

  const expiresAt = share?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    const check = () => {
      if (expiresAt <= Date.now()) setExpired(true);
    };
    check();
    const id = window.setInterval(check, 60_000);
    return () => window.clearInterval(id);
  }, [expiresAt]);

  useEffect(() => {
    if (!isExpired) return;
    const id = window.setTimeout(onBackToDirectory, 1500);
    return () => window.clearTimeout(id);
  }, [isExpired, onBackToDirectory]);

  if (loading) {
    return <PageLoader className="bg-slate-50" />;
  }

  if (!!error || !share || isExpired) {
    return (
      <div className="h-screen h-dvh overflow-y-auto bg-slate-50">
        <ExpiredOrErrorPanel
          message={
            isExpired
              ? 'This share has expired.'
              : (error ?? 'Share not found.')
          }
          onBack={onBackToDirectory}
        />
      </div>
    );
  }

  return (
    <SubsDashboardProvider share={share} rosterState={rosterState}>
      <SubBoardScreenContent
        share={share}
        onBackToDirectory={onBackToDirectory}
        onChangeBuilding={onChangeBuilding}
      />
    </SubsDashboardProvider>
  );
};

interface SubBoardScreenContentProps {
  share: SubstituteShareDoc;
  onBackToDirectory: () => void;
  onChangeBuilding: () => void;
}

export const SubBoardScreenContent: React.FC<SubBoardScreenContentProps> = ({
  share,
  onBackToDirectory,
  onChangeBuilding,
}) => {
  const { resetWidgets, rosterStatus, loadRosters } = useSubsControl();
  const { canAccessFeature } = useAuth();
  const [resetKey, setResetKey] = useState(0);

  const teacherName = share.originalAuthorName ?? 'Teacher';
  const boardName = share.name ?? 'Untitled board';
  const accent = useMemo(
    () => teacherCardAccent(share.shareId),
    [share.shareId]
  );
  const initials = useMemo(() => teacherInitials(teacherName), [teacherName]);

  const handleReset = () => {
    resetWidgets();
    setResetKey((k) => k + 1);
  };

  return (
    <div className="min-h-screen relative overflow-hidden bg-slate-50">
      <SubProfileToolbar
        teacherName={teacherName}
        teacherInitials={initials}
        accentColor={accent}
        boardName={boardName}
        expiresAt={share.expiresAt ?? 0}
        onReset={handleReset}
        onBackToDirectory={onBackToDirectory}
        onChangeBuilding={onChangeBuilding}
      />

      <div className="fixed top-4 right-4 z-40 flex items-center gap-2">
        <SubsHelpButton variant="board" />
        <SubRosterPrompt
          status={rosterStatus}
          teacherName={teacherName}
          onLoad={() => void loadRosters()}
        />
        <div className="hidden md:flex items-center gap-2 rounded-full bg-white/85 backdrop-blur-xl border border-slate-200/70 shadow-md px-3 py-1.5 text-[11px] font-medium text-slate-600 pointer-events-none">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          Substitute view. Widgets are locked.
        </div>
      </div>

      <main className="absolute inset-0 pt-20">
        <SubBoardCanvas resetKey={resetKey} />
      </main>
      {/* The teacher's pull-out reminders fire once the sub loads the class lists. */}
      {canAccessFeature('group-reminders') &&
        canAccessFeature('group-schedules') && <GroupReminderHost />}
    </div>
  );
};

export const ExpiredOrErrorPanel: React.FC<{
  message: string;
  onBack: () => void;
  hint?: string;
  actionLabel?: string;
}> = ({ message, onBack, hint, actionLabel }) => (
  <main className="min-h-screen flex items-center justify-center px-8">
    <div className="max-w-md text-center text-slate-900">
      <h2 className="text-2xl font-bold tracking-tight">{message}</h2>
      <p className="mt-2 text-sm text-slate-600">
        {hint ?? 'Returning you to the teacher directory.'}
      </p>
      <Button
        type="button"
        onClick={onBack}
        {...tourAttr('subs.error-back')}
        variant="outline"
        textCase="sentence"
        size="sm"
        className="mt-6"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        {actionLabel ?? 'Back to directory'}
      </Button>
    </div>
  </main>
);
