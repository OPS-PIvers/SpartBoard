import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ReturnToAssignmentsButton } from '@/components/quiz/ReturnToAssignmentsButton';

const original = window.location;
const assign = vi.fn();

beforeEach(() => {
  assign.mockClear();
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { ...original, assign },
  });
});

afterEach(() => {
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: original,
  });
});

describe('ReturnToAssignmentsButton', () => {
  it.each([
    [
      'staff after a quiz a teacher assigned to staff',
      {
        audience: 'staff' as const,
        plModuleId: 'staff-quiz-s1',
        plPartId: 'activity',
      },
      '/learning',
    ],
    ['a student', {}, '/my-assignments'],
  ])('takes %s to the right page', (_who, session, href) => {
    render(<ReturnToAssignmentsButton session={session} />);
    fireEvent.click(screen.getByRole('button'));
    expect(assign).toHaveBeenCalledWith(href);
  });
});
