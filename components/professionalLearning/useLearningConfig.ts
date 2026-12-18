import { useEffect, useState } from 'react';
import type { LearningConfig } from '@/config/professionalLearning';
import { watchLearningConfig } from './data/learningConfig';

export function useLearningConfig(enabled: boolean): {
  config: LearningConfig | null;
  error: boolean;
} {
  const [state, setState] = useState<{
    config: LearningConfig | null;
    error: boolean;
  }>({ config: null, error: false });

  useEffect(() => {
    if (!enabled) return;
    return watchLearningConfig(
      (config) => setState({ config, error: false }),
      () => setState({ config: null, error: true })
    );
  }, [enabled]);

  return enabled ? state : { config: null, error: false };
}
