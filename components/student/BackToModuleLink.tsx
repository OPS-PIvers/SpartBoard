import React from 'react';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { learningReturnHref } from '@/config/professionalLearning';
import type { AudienceSessionFields } from '@/types';

/** "Continue" back to the module, on a staff activity opened from a Professional Learning module; nothing elsewhere. */
export const BackToModuleLink: React.FC<{
  session: AudienceSessionFields | null | undefined;
  className: string;
}> = ({ session, className }) => {
  const { t } = useTranslation();
  const href = learningReturnHref(session);
  if (!href) return null;
  return (
    // no-tour-anchor: staff activity page; live tours walk the board.
    <a href={href} className={className}>
      {t('quizStudent.common.continueModule')}
      <ArrowRight className="h-4 w-4" aria-hidden="true" />
    </a>
  );
};
