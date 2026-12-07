// Library page > Quizzes and Question banks: the Quiz widget's own library, with items opening as pages.
import React, { useCallback, useMemo } from 'react';
import type { QuizConfig, WidgetData } from '@/types';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { QuizLibraryPageView } from '@/components/widgets/QuizWidget/Widget';
import {
  LocalWidgetConfigScope,
  type WidgetConfigRecord,
} from '@/components/sharedBoard/LocalWidgetConfigScope';
import { useLibraryPageItem } from './useLibraryPageItem';

export type QuizLibraryTab = 'library' | 'banks';

/** Never on a board: the scope keeps its config in memory. */
const PAGE_WIDGET: WidgetData = {
  id: 'library-page-quiz',
  type: 'quiz',
  x: 0,
  y: 0,
  w: 1200,
  h: 800,
  z: 1,
  flipped: false,
  config: {
    ...(WIDGET_DEFAULTS.quiz.config as QuizConfig),
    view: 'manager',
    managerTab: 'library',
  },
};

export const QuizzesSection: React.FC<{
  tab: QuizLibraryTab;
  onTabChange: (tab: QuizLibraryTab) => void;
}> = ({ tab, onTabChange }) => {
  // A quiz preview or results view is a page; browser back returns to the list.
  const [openView, setOpenView] = useLibraryPageItem<string>();
  const controlled = useMemo(
    () => ({ managerTab: tab, view: openView ?? 'manager' }),
    [tab, openView]
  );
  const onConfigPatch = useCallback(
    (patch: WidgetConfigRecord) => {
      const nextTab = patch.managerTab;
      if (nextTab === 'library' || nextTab === 'banks') onTabChange(nextTab);
      if (typeof patch.view === 'string') {
        setOpenView(patch.view === 'manager' ? null : patch.view);
      }
    },
    [onTabChange, setOpenView]
  );
  return (
    <div className="relative min-h-0 flex-1" style={{ containerType: 'size' }}>
      <LocalWidgetConfigScope
        widget={PAGE_WIDGET}
        controlled={controlled}
        onConfigPatch={onConfigPatch}
      >
        {(widget) => (
          <QuizLibraryPageView
            widget={widget}
            backLabel={
              tab === 'banks' ? 'Back to Question banks' : 'Back to Quizzes'
            }
          />
        )}
      </LocalWidgetConfigScope>
    </div>
  );
};
