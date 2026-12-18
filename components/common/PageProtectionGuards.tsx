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

/** Shown once this page's attempt moved to another tab, so the old copy can't be worked in. */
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

/** Fullscreen can't open in a cross-site frame, and a new tab of ours would lose the frame's sign-in, so the student uses the host's pop out. */
const PopOutCover: React.FC = () => {
  // While this is up the frame is inert: leaving for the pop out isn't a warning and nothing here submits.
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

/** Covers the page until the student is in fullscreen; skipped where fullscreen isn't available. */
export const FullscreenCover: React.FC<{
  required: boolean;
  /** Published results wording instead of the activity's. */
  results?: boolean;
}> = ({ required, results = false }) => {
  const isFullscreen = useSyncExternalStore(
    subscribeFullscreen,
    isFullscreenNow,
    () => false
  );
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  // The tab warning's button can also open fullscreen, so watch for it instead of the Start click.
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
        {started
          ? 'Return to fullscreen'
          : results
            ? 'Viewing results uses fullscreen'
            : 'This activity uses fullscreen'}
      </h2>
      <p className="max-w-sm text-sm text-slate-600">
        {started
          ? results
            ? 'Your teacher asked for fullscreen while you view results.'
            : 'Your teacher asked for fullscreen during this activity.'
          : 'Select Start to open it in fullscreen.'}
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
        {started ? 'Return to fullscreen' : 'Start'}
      </Button>
    </div>
  );
};

/** Covers the page until it runs in a school Chrome profile; checked again each time the student returns. */
export const SchoolProfileCover: React.FC<{
  required: boolean;
  /** Told each settled result, so the page can show the teacher who is covered. */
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

/** Print block and fullscreen cover for a quiz or video activity page; `wholePage` also blocks the clipboard everywhere. */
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
    <FullscreenCover
      required={protection?.fullscreenRequired === true}
      results
    />
    <SchoolProfileCover required={schoolProfile} />
  </>
);
