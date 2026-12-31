import React, { useMemo } from 'react';
import type { GuidedLearningSet } from '@/types';
import { StepsView } from './StepsView';
import { StepsWalkthrough } from './StepsWalkthrough';
import { stepsFromLiveTour } from './liveSteps';
import type { StepPictures } from './stepsModel';
import { useStepsLabels } from './useStepsLabels';

export const LiveTourStepsView: React.FC<{
  set: GuidedLearningSet;
}> = ({ set }) => {
  const labels = useStepsLabels();
  const { steps, urls } = useMemo(() => stepsFromLiveTour(set), [set]);
  const pictures = useMemo<StepPictures>(
    () =>
      Object.fromEntries(
        Object.entries(urls).map(([id, src]) => [
          id,
          { status: 'ready' as const, src },
        ])
      ),
    [urls]
  );
  return (
    <StepsView
      steps={steps}
      pictures={pictures}
      labels={labels}
      walkthrough={StepsWalkthrough}
      print={{ title: set.title }}
    />
  );
};
