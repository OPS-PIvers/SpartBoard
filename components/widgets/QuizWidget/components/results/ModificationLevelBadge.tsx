// The "Level 1" / "Level 2" tag by a student who took a Modified version.
import React from 'react';
import { SessionBadge } from '@/components/common/sessionViews/SessionBadge';
import type { QuizResponse } from '@/types';
import {
  modificationLevelForResponse,
  type ModifiedSource,
} from '@/utils/quizCalcResponse';

export const ModificationLevelBadge: React.FC<{
  response: Pick<QuizResponse, 'studentUid' | 'modificationLevel'>;
  source: ModifiedSource | null | undefined;
}> = ({ response, source }) => {
  const level = modificationLevelForResponse(response, source);
  if (level === 0) return null;
  return (
    <span className="shrink-0">
      <SessionBadge tone="neutral" label={`Level ${level}`} />
    </span>
  );
};
