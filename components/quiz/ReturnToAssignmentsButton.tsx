import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import type { AudienceSessionFields } from '@/types';
import {
  learningReturnHref,
  studentWorkHomeHref,
} from '@/config/professionalLearning';
import { tourAttr } from '@/config/tourAnchors';
import { useHomeLink } from '@/hooks/useStaffLearningAccess';

export const ReturnToAssignmentsButton: React.FC<{
  session: AudienceSessionFields;
  variant?: 'card' | 'standalone';
}> = ({ session, variant = 'card' }) => {
  const { t } = useTranslation();
  const moduleHref = learningReturnHref(session);
  const home = useHomeLink(studentWorkHomeHref(session));
  return (
    <button
      {...tourAttr('student.quiz.back-to-list')}
      type="button"
      onClick={() => {
        window.location.assign(home.href);
      }}
      className={`${home.ready ? '' : 'invisible '}${
        variant === 'standalone'
          ? 'inline-flex items-center gap-2 px-5 py-2.5 bg-brand-blue-primary hover:bg-brand-blue-dark text-white text-sm font-bold rounded-full transition-colors'
          : 'w-full py-3 bg-brand-blue-primary hover:bg-brand-blue-dark text-white font-bold rounded-2xl flex items-center justify-center gap-2 transition-colors shadow-xs shadow-brand-blue-primary/20'
      }`}
    >
      {moduleHref
        ? t('quizStudent.common.continueModule')
        : home.toBoard
          ? t('boardsModal.backToBoard')
          : t('quizStudent.common.backToAssignments')}{' '}
      <ArrowRight className="w-4 h-4" />
    </button>
  );
};
