import React, { useMemo, useRef, useState } from 'react';
import { ToggleRow } from '@/components/common/ToggleRow';
import { useTranslation } from 'react-i18next';
import { KeyRound, Pencil } from 'lucide-react';
import type { GuidedLearningSet, GuidedLearningStep } from '@/types';
import {
  dedupeStepsById,
  toPublicStep,
} from '@/hooks/useGuidedLearningSession';
import { GuidedLearningPlayer } from '../GuidedLearningPlayer';
import type { DevicePreset, StepEvent } from '../../types/stage';
import { DeviceFrame } from './DeviceFrame';
import { tourAttr } from '@/config/tourAnchors';

interface StudioPlayModeProps {
  set: GuidedLearningSet;
  preset: DevicePreset;
  startStepId: string | null;
  onStepShown: (stepId: string) => void;
  onExit: () => void;
}

/** "Play from here": the real player, as students get it, in the canvas's device frame. */
export const StudioPlayMode: React.FC<StudioPlayModeProps> = ({
  set,
  preset,
  startStepId,
  onStepShown,
  onExit,
}) => {
  const { t } = useTranslation();
  const [showKey, setShowKey] = useState(false);
  const [resumeStepId, setResumeStepId] = useState(startStepId);
  const currentStepRef = useRef<string | null>(startStepId);
  // Steps go through the same mirror an assignment uses, so preview can't show what students won't get.
  const studentSet = useMemo(
    () => ({
      ...set,
      steps: dedupeStepsById(set.steps).map(
        toPublicStep
      ) as unknown as GuidedLearningStep[],
    }),
    [set]
  );
  const onStepEvent = (e: StepEvent) => {
    if (e.type !== 'enter') return;
    currentStepRef.current = e.stepId;
    onStepShown(e.stepId);
  };
  return (
    <div
      className="relative flex h-full flex-col gap-3"
      data-testid="gl-studio-play"
    >
      <div className="flex shrink-0 items-center justify-center gap-2">
        <button
          type="button"
          {...tourAttr('studio.play-exit')}
          onClick={onExit}
          className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-1.5 text-sm font-bold text-slate-700 shadow-md transition-colors hover:bg-slate-50"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
          {t('glStudio.backToEditing')}
        </button>
        <ToggleRow
          layout="inline"
          pill
          size="xs"
          showLabels={false}
          activeColor="bg-amber-500"
          anchor={tourAttr('studio.play-show-key')}
          labelClassName="flex items-center gap-2 text-sm font-bold text-slate-700"
          label={
            <>
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {t('glStudio.showAnswerKey')}
            </>
          }
          ariaLabel={t('glStudio.showAnswerKey')}
          checked={showKey}
          onChange={(on) => {
            setResumeStepId(currentStepRef.current);
            setShowKey(on);
          }}
        />
      </div>
      <div className="min-h-0 flex-1">
        <DeviceFrame preset={preset}>
          <GuidedLearningPlayer
            // Remount on toggle, resuming at the step on screen.
            key={showKey ? 'key' : 'student'}
            set={showKey ? set : studentSet}
            teacherMode={showKey}
            startStepId={resumeStepId ?? undefined}
            onStepEvent={onStepEvent}
          />
        </DeviceFrame>
      </div>
    </div>
  );
};
