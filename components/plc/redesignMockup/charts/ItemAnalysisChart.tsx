import React from 'react';
import type { ItemAnalysisQuestion } from '@/utils/plcDataOverview';
import { BarRows } from './BarRows';
import { ChartLegend } from './ChartTooltip';
import { ITEM_LEGEND, itemAnalysisRows } from './itemAnalysisRows';

export const ItemAnalysisLegend: React.FC = () => (
  <ChartLegend items={ITEM_LEGEND} />
);

export const ItemAnalysisChart: React.FC<{
  questions: ItemAnalysisQuestion[];
  breakAfterReteach?: boolean;
  targetOf?: Record<string, string>;
}> = ({ questions, breakAfterReteach = true, targetOf }) => (
  <BarRows
    rows={itemAnalysisRows(questions, {
      flagReteach: true,
      breakAfterReteach,
      targetOf,
    })}
    columns="grid-cols-[minmax(0,17rem)_minmax(0,1fr)_minmax(0,15rem)]"
  />
);
