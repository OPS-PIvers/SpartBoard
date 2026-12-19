import { tourAttr } from '@/config/tourAnchors';
import { TextField } from '@/components/common/TextField';
import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  RefreshCw,
  Trophy,
} from 'lucide-react';
import type { GuidedLearningSession } from '@/types';
import { AUTH_PAGE_BG } from '@/components/auth/authShellStyles';
import {
  GL_PRIMARY_BUTTON,
  GuidedLearningLogo,
  GuidedLearningScreenShell,
  GuidedLearningWelcomeHeader,
  GuidedLearningWelcomeMessage,
} from './GuidedLearningScreenShell';
import { StudentPeriodPicker } from '@/components/student/StudentPeriodScreens';

import { TextLinkButton } from '@/components/common/TextLinkButton';
import { PageLoader } from '@/components/common/PageLoader';
import { BackToModuleLink } from '@/components/student/BackToModuleLink';
import { learningReturnHref } from '@/config/professionalLearning';

export const FullPageLoader: React.FC<{ message?: string }> = ({ message }) => {
  const { t } = useTranslation();
  return (
    <PageLoader
      label={message ?? t('glStudent.loading')}
      className={AUTH_PAGE_BG}
    />
  );
};

export const ErrorScreen: React.FC<{ message: string }> = ({ message }) => {
  const { t } = useTranslation();
  return (
    <GuidedLearningScreenShell>
      <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
        <AlertCircle
          className="h-7 w-7 text-brand-red-primary"
          aria-hidden="true"
        />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
        {t('glStudent.error.title')}
      </h1>
      <p className="mt-2 text-sm text-slate-600">{message}</p>
    </GuidedLearningScreenShell>
  );
};

export const StartScreen: React.FC<{
  session: GuidedLearningSession;
  pin: string;
  onPinChange: (v: string) => void;
  selectedPeriod: string | null;
  onPeriodChange: (v: string | null) => void;
  isViewOnly: boolean;
  staffName?: string;
  onStart: () => void;
  error?: string | null;
  busy?: boolean;
}> = ({
  session,
  pin,
  onPinChange,
  selectedPeriod,
  onPeriodChange,
  isViewOnly,
  staffName,
  onStart,
  error = null,
  busy = false,
}) => {
  const { t } = useTranslation();
  const periods = session.periodNames ?? [];
  const needsPeriodPicker =
    !isViewOnly && periods.length > 1 && !selectedPeriod;

  if (needsPeriodPicker) {
    return (
      <StudentPeriodPicker
        title={session.title}
        periods={periods}
        pendingPeriod={null}
        onPick={onPeriodChange}
        optionTourId="student.guided-learning.period-option"
      />
    );
  }

  const welcomeMessage = session.welcomeMessage?.trim() ?? '';
  const welcomeImage = session.welcomeEnabled ? session.welcomeImageUrl : '';
  const showWelcome =
    Boolean(session.welcomeEnabled) &&
    (welcomeMessage.length > 0 || Boolean(welcomeImage));

  return (
    <GuidedLearningScreenShell wide={showWelcome}>
      <GuidedLearningWelcomeHeader
        title={session.title}
        imageUrl={welcomeImage}
        imageAlt={session.welcomeImageAlt}
      >
        {showWelcome ? (
          welcomeMessage ? (
            <GuidedLearningWelcomeMessage text={welcomeMessage} />
          ) : null
        ) : (
          <p
            data-testid="gl-start-mode-chip"
            className="mt-2 text-sm text-slate-500"
          >
            {t(`glPlayer.modeChip.${session.mode}`)}
            {/* A per-period session's steps stay hidden until the period opens. */}
            {session.stepsInContent && session.publicSteps.length === 0
              ? null
              : ` · ${t('glStudent.start.steps', {
                  count: session.publicSteps.length,
                })}`}
          </p>
        )}
      </GuidedLearningWelcomeHeader>

      {!isViewOnly && selectedPeriod && periods.length > 1 && (
        <div className="mt-6 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5">
          <span className="text-xs text-slate-500">
            {t('glStudent.start.class')}
          </span>
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold text-slate-900">
              {selectedPeriod}
            </span>
            <TextLinkButton
              onClick={() => onPeriodChange(null)}
              anchor={tourAttr('student.guided-learning.change-class')}
              tone="brand"
              underline
            >
              {t('glStudent.start.change')}
            </TextLinkButton>
          </div>
        </div>
      )}

      {staffName !== undefined && (
        <p className="mt-6 text-sm text-slate-600">
          Signed in as{' '}
          <span className="font-semibold text-slate-900">{staffName}</span>
        </p>
      )}

      {!isViewOnly && staffName === undefined && (
        <div className="mt-6">
          <label
            htmlFor="gl-student-pin"
            className="mb-1.5 block text-left text-xs font-medium text-slate-600"
          >
            {t('glStudent.start.pin')}{' '}
            <span className="font-normal text-slate-500">
              {t('glStudent.start.optional')}
            </span>
          </label>
          <TextField
            anchor={tourAttr('student.guided-learning.pin')}
            id="gl-student-pin"
            value={pin}
            onChange={onPinChange}
            placeholder={t('glStudent.start.pinPlaceholder')}
            maxLength={10}
            align="center"
            className="tracking-widest placeholder-slate-400"
          />
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 text-sm text-brand-red-primary">
          {error}
        </p>
      )}

      <button
        {...tourAttr('student.guided-learning.start')}
        onClick={onStart}
        disabled={busy}
        className={`mt-7 ${GL_PRIMARY_BUTTON}`}
      >
        {showWelcome
          ? t('glStudent.start.getStarted')
          : t('glStudent.start.start')}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </GuidedLearningScreenShell>
  );
};

export const CompletionScreen: React.FC<{
  session: GuidedLearningSession;
  score: number | null;
  isViewOnly: boolean;
  visibility: NonNullable<GuidedLearningSession['scoreVisibility']>;
  onReplay: () => void;
}> = ({ session, score, isViewOnly, visibility, onReplay }) => {
  const { t } = useTranslation();
  if (isViewOnly) {
    return (
      <GuidedLearningScreenShell>
        <GuidedLearningLogo />
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 break-words">
          {session.title}
        </h1>
        <p className="mt-3 text-sm text-slate-600">
          {t('glStudent.complete.reachedEnd')}
        </p>
        <button
          {...tourAttr('student.guided-learning.replay')}
          onClick={onReplay}
          className={`mt-7 ${GL_PRIMARY_BUTTON}`}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {t('glStudent.complete.replay')}
        </button>
      </GuidedLearningScreenShell>
    );
  }

  if (visibility === 'none') {
    return (
      <GuidedLearningScreenShell>
        <DoneMark />
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 break-words">
          {session.title}
        </h1>
        <p className="mt-3 text-sm text-slate-600">
          {t('glStudent.complete.submitted')}
        </p>
        {!learningReturnHref(session) && (
          <p className="mt-1 text-sm text-slate-500">
            {t('glStudent.complete.askTeacher')}
          </p>
        )}
        <BackToModuleLink
          session={session}
          className={`mt-7 ${GL_PRIMARY_BUTTON}`}
        />
      </GuidedLearningScreenShell>
    );
  }

  return (
    <GuidedLearningScreenShell>
      <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-amber-50">
        <Trophy className="h-7 w-7 text-amber-500" aria-hidden="true" />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 break-words">
        {session.title}
      </h1>
      <p className="mt-3 text-lg font-semibold text-emerald-700">
        {t('glStudent.complete.complete')}
      </p>
      {score !== null && (
        <p className="mt-1 text-sm text-slate-600">
          <Trans
            i18nKey="glStudent.complete.scored"
            values={{ score }}
            components={{ b: <span className="font-bold text-slate-900" /> }}
          />
        </p>
      )}
      <p className="mt-3 text-sm text-slate-500">
        {t('glStudent.complete.submitted')}
      </p>
      <BackToModuleLink
        session={session}
        className={`mt-7 ${GL_PRIMARY_BUTTON}`}
      />
    </GuidedLearningScreenShell>
  );
};

const DoneMark: React.FC = () => (
  <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50">
    <CheckCircle2 className="h-7 w-7 text-emerald-600" aria-hidden="true" />
  </div>
);
