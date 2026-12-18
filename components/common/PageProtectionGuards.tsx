import { Button } from '@/components/common/Button';
import React, {
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  enterFullscreen,
  fullscreenSupported,
  isAppleTouchDevice,
  isFullscreenNow,
  subscribeFullscreen,
  useClipboardBlock,
  usePrintBlock,
} from '@/hooks/usePageProtections';
import { ExternalLink, Maximize } from 'lucide-react';
import { useSchoolProfileGate } from '@/hooks/useSchoolProfileGate';
import { SchoolProfileCard } from '@/components/common/SchoolProfileCard';
import { StudentBrandBackdrop } from '@/components/student/StudentBrandBackdrop';
import type { PageProtections } from '@/utils/pageProtections';
import type { ResultsProtection } from '@/types';
import {
  clearPopOutPending,
  getHandOffState,
  isSchoologyFrame,
  markPopOutPending,
  subscribeHandOff,
} from '@/utils/attemptHandOff';
import { Spinner } from '@/components/common/Spinner';

const COVER_CLASS =
  'fixed inset-0 flex flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center';

export const HandedOffCover: React.FC = () => {
  const state = useSyncExternalStore(
    subscribeHandOff,
    getHandOffState,
    () => 'active' as const
  );
  if (state !== 'handed-off') return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="handed-off-cover-title"
      className={`${COVER_CLASS} z-quiz-lock-top`}
    >
      <ExternalLink className="h-12 w-12 text-brand-blue-primary" aria-hidden />
      <h2
        id="handed-off-cover-title"
        className="text-2xl font-black text-slate-800"
      >
        This activity is open in another tab
      </h2>
      <p className="max-w-sm text-sm text-slate-600">
        Finish your work in that tab.
      </p>
    </div>
  );
};

const PopOutCover: React.FC = () => {
  useEffect(() => {
    markPopOutPending();
    return clearPopOutPending;
  }, []);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pop-out-cover-title"
      className={`${COVER_CLASS} z-quiz-lock`}
    >
      <Maximize className="h-12 w-12 text-brand-blue-primary" aria-hidden />
      <h2
        id="pop-out-cover-title"
        className="text-2xl font-black text-slate-800"
      >
        Open this activity in a new tab
      </h2>
      <p className="max-w-sm text-sm text-slate-600">
        Your teacher asked for fullscreen. Fullscreen does not work on this
        page.
      </p>
      <p className="max-w-sm text-sm font-semibold text-slate-700">
        Use the pop out button on your class page.
      </p>
    </div>
  );
};

let fullscreenHolds = 0;

export const FullscreenCover: React.FC<{ required: boolean }> = ({
  required,
}) => {
  const isFullscreen = useSyncExternalStore(
    subscribeFullscreen,
    isFullscreenNow,
    () => false
  );
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  if (required && isFullscreen && !started) setStarted(true);

  // Leave the page fullscreen once nothing requires it (submitted, ended); results that also require it keep it.
  useEffect(() => {
    if (!required) return;
    fullscreenHolds += 1;
    return () => {
      fullscreenHolds -= 1;
      queueMicrotask(() => {
        if (
          fullscreenHolds === 0 &&
          document.fullscreenElement === document.documentElement
        )
          document.exitFullscreen().catch(() => undefined);
      });
    };
  }, [required]);

  if (!required || isFullscreen) return null;
  if (!fullscreenSupported())
    return isSchoologyFrame() && !isAppleTouchDevice() ? <PopOutCover /> : null;

  const enter = () => {
    setFailed(false);
    void enterFullscreen().then((ok) => setFailed(!ok));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="fullscreen-cover-title"
      className="fixed inset-0 z-quiz-lock flex flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center"
    >
      <Maximize className="h-12 w-12 text-brand-blue-primary" aria-hidden />
      <h2
        id="fullscreen-cover-title"
        className="text-2xl font-black text-slate-800"
      >
        {started ? 'Return to fullscreen' : 'This page requires fullscreen'}
      </h2>
      <p className="max-w-sm text-sm text-slate-600">
        {started
          ? 'Your teacher asked for fullscreen on this page.'
          : 'Select Open to view it in fullscreen.'}
      </p>
      {failed && (
        <p className="text-sm font-semibold text-brand-red-primary">
          Fullscreen didn&apos;t open. Try again.
        </p>
      )}
      {/* no-tour-anchor: student page; live tours run in the teacher app */}
      <Button
        type="button"
        onClick={enter}
        textCase="sentence"
        size="lg"
        shape="xl"
      >
        {started ? 'Return to fullscreen' : 'Open'}
      </Button>
    </div>
  );
};

export const SchoolProfileCover: React.FC<{
  required: boolean;
  onBlockedChange?: (blocked: boolean) => void;
}> = ({ required, onBlockedChange }) => {
  const { gate, passedBefore, recheck } = useSchoolProfileGate(required);
  const report = useEffectEvent((blocked: boolean) =>
    onBlockedChange?.(blocked)
  );
  useEffect(() => {
    if (gate === 'off' || gate === 'checking') return;
    report(gate !== 'ok');
  }, [gate]);
  if (gate === 'off' || gate === 'ok') return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={
        gate === 'checking' ? undefined : 'school-profile-cover-title'
      }
      aria-label={gate === 'checking' ? 'Checking your browser' : undefined}
      className="fixed inset-0 z-quiz-lock-top overflow-y-auto bg-slate-50 font-sans"
    >
      <StudentBrandBackdrop fixed={false} />
      <div className="relative flex min-h-full items-center justify-center px-4 py-8">
        {gate === 'checking' ? (
          <Spinner size="ml" tone="brand" />
        ) : (
          <SchoolProfileCard
            state={gate}
            titleId="school-profile-cover-title"
            returning={passedBefore}
            onRecheck={recheck}
          />
        )}
      </div>
    </div>
  );
};

export const PageProtectionGuards: React.FC<{
  protections: PageProtections;
  wholePage?: boolean;
  onSchoolProfileBlocked?: (blocked: boolean) => void;
}> = ({ protections, wholePage = false, onSchoolProfileBlocked }) => {
  useClipboardBlock(wholePage && protections.blockClipboard);
  usePrintBlock(protections.blockPrint);
  return (
    <>
      <FullscreenCover required={protections.fullscreen} />
      <SchoolProfileCover
        required={protections.schoolProfile === true}
        onBlockedChange={onSchoolProfileBlocked}
      />
      <HandedOffCover />
    </>
  );
};

/** Fullscreen and school profile covers for a published results page. */
export const ResultsPageGuards: React.FC<{
  protection: ResultsProtection | undefined;
  schoolProfile: boolean;
}> = ({ protection, schoolProfile }) => (
  <>
    <FullscreenCover required={protection?.fullscreenRequired === true} />
    <SchoolProfileCover required={schoolProfile} />
  </>
);
