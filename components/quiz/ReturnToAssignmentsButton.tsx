import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import type { AudienceSessionFields } from '@/types';
import { learningReturnHref } from '@/config/professionalLearning';
import { tourAttr } from '@/config/tourAnchors';

/** Back button after a submit: `card` fills the answer card, `standalone` sizes to its label. */
export const ReturnToAssignmentsButton: React.FC<{
  session: AudienceSessionFields;
  variant?: 'card' | 'standalone';
}> = ({ session, variant = 'card' }) => {
  const { t } = useTranslation();
  const moduleHref = learningReturnHref(session);
  return (
    <button
      {...tourAttr('student.quiz.back-to-list')}
      type="button"
      onClick={() => {
        window.location.assign(moduleHref ?? '/my-assignments');
      }}
      className={
        variant === 'standalone'
          ? 'inline-flex items-center gap-2 px-5 py-2.5 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-full transition-colors'
          : 'w-full py-3 bg-brand-blue-primary hover:bg-brand-blue-dark text-white font-bold rounded-2xl flex items-center justify-center gap-2 transition-colors shadow-xs shadow-brand-blue-primary/20'
      }
    >
      {moduleHref
        ? t('quizStudent.common.continueModule')
        : t('quizStudent.common.backToAssignments')}{' '}
      <ArrowRight className="w-4 h-4" />
    </button>
  );
};
