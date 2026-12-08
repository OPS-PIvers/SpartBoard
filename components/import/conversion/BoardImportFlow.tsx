import React, { useState } from 'react';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { tourAttr } from '@/config/tourAnchors';
import type { ConversionInput } from '@/utils/import/aiConversion';
import {
  planBoardFromImport,
  type BoardPlan,
} from '@/utils/import/boardConversion';
import { BoardImportReview } from './BoardImportReview';
import { AiConversionWait } from './AiConversionWait';
import { useAiConversionRun } from './useAiConversionRun';

interface BoardImportFlowProps {
  input: ConversionInput;
  onClose: () => void;
  /** Runs once the new board is made. */
  onCreated?: () => void;
}

/** Plans a board from an imported page with AI, then shows the board review (D11). */
export const BoardImportFlow: React.FC<BoardImportFlowProps> = ({
  input,
  onClose,
  onCreated,
}) => {
  const { canAccessWidget } = useAuth();
  const { addToast } = useDashboard();
  const [plan, setPlan] = useState<BoardPlan | null>(null);
  useAiConversionRun(
    () =>
      planBoardFromImport(input, {
        screen: { w: window.innerWidth, h: window.innerHeight },
        canUseWidget: canAccessWidget,
      }),
    setPlan,
    (message) => {
      addToast(message, 'error');
      onClose();
    }
  );

  if (plan)
    return (
      <BoardImportReview plan={plan} onClose={onClose} onCreated={onCreated} />
    );
  return (
    <AiConversionWait
      title="New board"
      status="Planning board…"
      onCancel={onClose}
      cancelAnchor={tourAttr('import-review.board-cancel')}
    />
  );
};
