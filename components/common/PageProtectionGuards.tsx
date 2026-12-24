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
import { FullPageDialog } from '@/components/common/FullPageDialog';

const COVER_CLASS =
  'fixed inset-0 flex flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center';

const useHandedOff = (): boolean =>
  useSyncExternalStore(
    subscribeHandOff,
    getHandOffState,
    () => 'active' as const
  ) === 'handed-off';

export const HandedOffCover: React.FC = () => {
  if (!useHandedOff()) return null;
  return (
    <FullPageDialog
      blocksPage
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
    </FullPageDialog>
  );
};

const PopOutCover: React.FC = () => {
  return (
    <FullPageDialog
      blocksPage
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
    </FullPageDialog>
  );
};

let fullscreenHolds = 0;

export const FullscreenCover: React.FC<{
  required: boolean;
  covered?: boolean;
}> = ({ required, covered = false }) => {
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

  const waiting = required && !isFullscreen;
  const supported = !waiting || fullscreenSupported();
  const mustPopOut = !supported && isSchoologyFrame() && !isAppleTouchDevice();
  useEffect(() => {
    if (!mustPopOut) return;
    markPopOutPending();
    return clearPopOutPending;
  }, [mustPopOut]);

  if (!waiting || covered) return null;
  if (!supported) return mustPopOut ? <PopOutCover /> : null;

  const enter = () => {
    setFailed(false);
    void enterFullscreen().then((ok) => setFailed(!ok));
  };

  return (
    <FullPageDialog
      blocksPage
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
    </FullPageDialog>
  );
};

type ProfileGate = ReturnType<typeof useSchoolProfileGate>;

const isProfileCovering = ({ gate }: ProfileGate): boolean =>
  gate !== 'off' && gate !== 'ok';

export const SchoolProfileCover: React.FC<{
  profile: ProfileGate;
  covered?: boolean;
  onBlockedChange?: (blocked: boolean) => void;
}> = ({ profile, covered = false, onBlockedChange }) => {
  const { gate, passedBefore, recheck } = profile;
  const report = useEffectEvent((blocked: boolean) =>
    onBlockedChange?.(blocked)
  );
  useEffect(() => {
    if (gate === 'off' || gate === 'checking') return;
    report(gate !== 'ok');
  }, [gate]);
  if (covered || gate === 'off' || gate === 'ok') return null;
  return (
    <FullPageDialog
      blocksPage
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
    </FullPageDialog>
  );
};

export const PageProtectionGuards: React.FC<{
  protections: PageProtections;
  wholePage?: boolean;
  onSchoolProfileBlocked?: (blocked: boolean) => void;
}> = ({ protections, wholePage = false, onSchoolProfileBlocked }) => {
  useClipboardBlock(wholePage && protections.blockClipboard);
  usePrintBlock(protections.blockPrint);
  const profile = useSchoolProfileGate(protections.schoolProfile === true);
  const handedOff = useHandedOff();
  return (
    <>
      <FullscreenCover
        required={protections.fullscreen}
        covered={handedOff || isProfileCovering(profile)}
      />
      <SchoolProfileCover
        profile={profile}
        covered={handedOff}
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
}> = ({ protection, schoolProfile }) => {
  const profile = useSchoolProfileGate(schoolProfile);
  return (
    <>
      <SchoolProfileCover profile={profile} />
      <FullscreenCover
        required={protection?.fullscreenRequired === true}
        covered={isProfileCovering(profile)}
      />
    </>
  );
};
