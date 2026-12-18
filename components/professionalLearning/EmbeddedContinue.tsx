import { useEffect } from 'react';
import { PL_CONTINUE_MESSAGE } from '@/config/professionalLearning';

export const EmbeddedContinue: React.FC = () => {
  useEffect(() => {
    window.parent.postMessage(
      { type: PL_CONTINUE_MESSAGE },
      window.location.origin
    );
  }, []);
  return null;
};
