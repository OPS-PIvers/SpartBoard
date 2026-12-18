import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { learningReturnHref } from '@/config/professionalLearning';
import type { AudienceSessionFields } from '@/types';

/** "Back to module" on a staff activity opened from a Professional Learning module; nothing elsewhere. */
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
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {t('quizStudent.common.backToModule')}
    </a>
  );
};
