import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/common/Button';
import { LoaderMark } from '@/components/common/PageLoader';
import { tourAttr } from '@/config/tourAnchors';
import { sanitizeQuizResponse } from '@/utils/security';
import {
  parseSnapshotRoot,
  renderAnnotatedSnapshot,
} from '@/utils/writtenAnnotations';

export const LoadFailed: React.FC<{
  messageKey: string;
  onRetry: () => Promise<void>;
}> = ({ messageKey, onRetry }) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center justify-center gap-3 p-4 text-center">
      <p className="text-sm text-slate-500">{t(messageKey)}</p>
      <Button
        {...tourAttr('student.quiz.reload')}
        onClick={() => void onRetry()}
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

export const PlainResponse: React.FC<{ snapshot: string; light?: boolean }> = ({
  snapshot,
  light = false,
}) => (
  <article
    className={`rich-text-content rounded-xl border p-4 text-sm leading-relaxed max-w-none min-w-0 wrap-break-word ${
      light
        ? 'border-slate-200 bg-white text-slate-800'
        : 'border-slate-700 bg-slate-800/60 text-slate-100'
    }`}
  >
    {renderAnnotatedSnapshot({
      root: parseSnapshotRoot(sanitizeQuizResponse(snapshot)),
      annotations: [],
    })}
  </article>
);
