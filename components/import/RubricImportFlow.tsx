import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Rubric } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { AI_CONVERSION_LIMIT_NOTE } from '@/utils/import/aiConversion';
import type { RubricFromSend } from '@/utils/import/rubricFromSend';
import type { RubricReadSource } from '@/utils/import/rubricRead';
import { loadOptionalChunk } from '@/utils/chunkLoadError';
import { AiConversionWait } from './conversion/AiConversionWait';
import { useAiConversionRun } from './conversion/useAiConversionRun';
import { RubricImportReview } from './RubricImportReview';

export type RubricImportJob =
  { ready: RubricFromSend } | { read: RubricReadSource };

interface RubricImportFlowProps {
  job: RubricImportJob;
  onCancel: () => void;
  onSave: (rubric: Rubric) => Promise<void>;
  onError: (message: string) => void;
  asPage?: { backLabel: string };
}

const loadRubricReader = (failedMessage: string) =>
  loadOptionalChunk(() => import('@/utils/import/rubricRead')).catch(
    (cause: unknown) => {
      throw new Error(failedMessage, { cause });
    }
  );

const AiRead: React.FC<
  Omit<RubricImportFlowProps, 'job'> & { source: RubricReadSource }
> = ({ source, onCancel, onError, ...review }) => {
  const { t } = useTranslation();
  const [read, setRead] = useState<RubricFromSend | null>(null);
  useAiConversionRun(
    async () => {
      const { readRubricWithAi } = await loadRubricReader(
        t('plcDashboard.rubricLibrary.importFailed')
      );
      return readRubricWithAi(source);
    },
    setRead,
    (message) => {
      onError(message);
      onCancel();
    }
  );
  if (read)
    return (
      <RubricImportReview
        draft={read.rubric}
        warnings={read.warnings}
        onCancel={onCancel}
        {...review}
      />
    );
  return (
    <AiConversionWait
      title="Import rubric"
      status="Reading rubric…"
      note={AI_CONVERSION_LIMIT_NOTE}
      onCancel={onCancel}
      cancelAnchor={tourAttr('import-rubric.reading-cancel')}
      zIndex="z-modal-deep"
    />
  );
};

export const RubricImportFlow: React.FC<RubricImportFlowProps> = ({
  job,
  ...props
}) => {
  if ('read' in job) return <AiRead source={job.read} {...props} />;
  const { onCancel, onSave, asPage } = props;
  return (
    <RubricImportReview
      draft={job.ready.rubric}
      warnings={job.ready.warnings}
      onCancel={onCancel}
      onSave={onSave}
      {...(asPage ? { asPage } : {})}
    />
  );
};
