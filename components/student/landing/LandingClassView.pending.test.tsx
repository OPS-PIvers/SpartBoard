import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StudentLandingLayout } from './StudentLandingLayout';
import { partitionLanding } from '@/utils/studentLanding';
import { getClassColor } from '@/utils/studentClassColors';

const props = {
  classes: [
    {
      classId: 'c1',
      name: 'Algebra',
      teachers: 'Ms. Ortiz',
      square: '1',
      periodLabel: 'Period 1',
      color: getClassColor('c1'),
    },
  ],
  partition: partitionLanding([], {}, 0, 'uid'),
  checks: {},
  inSessionIds: new Set<string>(),
  nowMs: 0,
  selectedClassId: 'c1',
  onSelectClass: vi.fn(),
  tab: 'assignments' as const,
  onTabChange: vi.fn(),
  gradesEnabled: true,
  pseudonymUid: 'uid',
  firstName: null,
  onLockedClick: vi.fn(),
  onOpenGradeOnly: vi.fn(),
};

describe('class view while the class page loads', () => {
  it('waits to draw the tabs under an agenda that has not arrived', () => {
    const { rerender } = render(
      <StudentLandingLayout {...props} classTopPending />
    );
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('status', { name: 'Loading' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Algebra' })).toBeTruthy();
    rerender(<StudentLandingLayout {...props} />);
    expect(screen.getByRole('tablist')).toBeTruthy();
  });
});
