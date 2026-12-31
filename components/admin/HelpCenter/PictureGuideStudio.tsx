import React, { Suspense } from 'react';
import type { GuidedLearningSet } from '@/types';
import { lazyNamed } from '@/utils/lazyNamed';

const GuidedLearningStudio = lazyNamed(
  () =>
    import('@/components/widgets/GuidedLearning/components/studio/GuidedLearningStudio'),
  'GuidedLearningStudio'
);

export const PictureGuideStudio: React.FC<{
  set: GuidedLearningSet;
  onSave: (set: GuidedLearningSet) => Promise<void>;
  onClose: () => void;
}> = ({ set, onSave, onClose }) => (
  <Suspense fallback={null}>
    <GuidedLearningStudio
      key={set.id}
      set={set}
      meta={null}
      onClose={onClose}
      onSave={onSave}
    />
  </Suspense>
);
