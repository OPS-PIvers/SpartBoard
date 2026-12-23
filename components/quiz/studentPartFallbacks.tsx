import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { LoaderMark } from '@/components/common/PageLoader';
import { tourAttr } from '@/config/tourAnchors';

export const LoadFailed: React.FC<{ messageKey: string }> = ({
  messageKey,
}) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center justify-center gap-3 p-4 text-center">
      <p className="text-sm text-slate-500">{t(messageKey)}</p>
      <Button
        {...tourAttr('student.quiz.reload')}
        onClick={() => window.location.reload()}
        textCase="sentence"
        shape="pill"
        className="min-h-[44px] px-5 text-sm"
      >
        {t('quizSubmit.tryAgain')}
      </Button>
    </div>
  );
};

export const CaptureLoading: React.FC = () => (
  <div className="flex flex-1 items-center justify-center">
    <LoaderMark />
  </div>
);
