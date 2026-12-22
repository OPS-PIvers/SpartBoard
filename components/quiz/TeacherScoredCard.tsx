import React from 'react';
import { useTranslation } from 'react-i18next';
import { UserRound } from 'lucide-react';

export const TeacherScoredCard: React.FC = () => {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-6">
      <UserRound
        aria-hidden
        className="h-6 w-6 shrink-0 text-brand-blue-primary"
      />
      <p className="text-base font-bold text-brand-blue-dark">
        {t('quizReview.teacherScored', 'Your teacher scores this one.')}
      </p>
    </div>
  );
};
