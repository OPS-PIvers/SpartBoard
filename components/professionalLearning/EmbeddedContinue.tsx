import { useEffect } from 'react';
import { PL_CONTINUE_MESSAGE } from '@/config/professionalLearning';

/** An activity's Continue link, inside the module page, tells the page instead of loading it again in the frame. */
export const EmbeddedContinue: React.FC = () => {
  useEffect(() => {
    window.parent.postMessage(
      { type: PL_CONTINUE_MESSAGE },
      window.location.origin
    );
  }, []);
  return null;
};
