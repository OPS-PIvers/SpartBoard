import React, { useState } from 'react';
import type { Rubric } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { AI_CONVERSION_LIMIT_NOTE } from '@/utils/import/aiConversion';
import type { RubricFromSend } from '@/utils/import/rubricFromSend';
import {
  readRubricWithAi,
  type RubricReadSource,
} from '@/utils/import/rubricRead';
import { AiConversionWait } from './conversion/AiConversionWait';
import { useAiConversionRun } from './conversion/useAiConversionRun';
import { RubricImportReview } from './RubricImportReview';

/** A rubric to review: already read (a Schoology send), or one the AI reads first. */
export type RubricImportJob =
  { ready: RubricFromSend } | { read: RubricReadSource };

interface RubricImportFlowProps {
  job: RubricImportJob;
  onCancel: () => void;
  onSave: (rubric: Rubric) => Promise<void>;
  /** The AI read failed; the flow is already closing. */
  onError: (message: string) => void;
  asPage?: { backLabel: string };
}

const AiRead: React.FC<
  Omit<RubricImportFlowProps, 'job'> & { source: RubricReadSource }
> = ({ source, onCancel, onError, ...review }) => {
  const [read, setRead] = useState<RubricFromSend | null>(null);
  useAiConversionRun(
    () => readRubricWithAi(source),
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

/** Every rubric import's one path: read with AI when needed, then review and save to the library. */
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
