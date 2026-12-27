import { act, renderHook } from '@testing-library/react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QuizData } from '@/types';
import type { QuizWidgetController } from '@/components/widgets/QuizWidget/controller/useQuizWidgetController';
import { useResultsClass } from '@/components/common/library/assigned/resultsClass';
import { QuizResultsScreen } from '@/components/widgets/QuizWidget/screens/QuizResultsScreen';

interface Shown {
  initialPeriod?: string;
  onPeriodChange: (period: string) => void;
}
const shown = vi.hoisted((): { props: unknown } => ({ props: null }));
vi.mock('@/components/widgets/QuizWidget/components/QuizResults', () => ({
  QuizResults: (props: unknown) => {
    shown.props = props;
    return null;
  },
}));
vi.mock('@/components/widgets/QuizWidget/screens/QuizSharedDialogs', () => ({
  QuizAssignmentSettings: () => null,
  QuizPublishDialogs: () => null,
  QuizSharePlcResultsDialog: () => null,
}));

describe('QuizResultsScreen class', () => {
  it('keeps the last class a teacher selected in Results, All classes included', () => {
    const { result } = renderHook(() => useResultsClass());
    act(() => result.current.setClass('a1', 'c2'));
    const open = (): Shown => {
      render(
        <QuizResultsScreen
          quiz={{ id: 'q' } as QuizData}
          controller={
            {
              config: { activeAssignmentId: 'a1' },
              paperGates: { paperSheets: { enabled: false } },
              assignmentsApi: { assignments: [] },
              settings: {},
              publish: {},
              actions: { resultsActions: {} },
              live: {
                session: { classPeriodByClassId: { c2: 'Period 2' } },
                responses: [],
                gradeFlow: { results: {} },
                resultsClass: result.current,
              },
            } as unknown as QuizWidgetController
          }
        />
      );
      return shown.props as Shown;
    };
    expect(open().initialPeriod).toBe('Period 2');
    act(() => open().onPeriodChange('all'));
    expect(open().initialPeriod).toBeUndefined();
    act(() => open().onPeriodChange('Period 1'));
    expect(open().initialPeriod).toBe('Period 1');
  });

  it('forgets the class once the monitor is opened from the list', () => {
    const { result } = renderHook(() => useResultsClass());
    act(() => result.current.setClass('a1', 'c2'));
    act(() => result.current.setClass('a1', null));
    expect(result.current.classOf('a1')).toBeNull();
  });
});
