import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReturnToAssignmentsButton } from '@/components/quiz/ReturnToAssignmentsButton';
import { clearStaffLearningAccessCache } from '@/hooks/useStaffLearningAccess';

const access = vi.hoisted((): { docs: Record<string, unknown> } => ({
  docs: {},
}));
vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: false,
  auth: { currentUser: { uid: 't1', email: 'pat@orono.k12.mn.us' } },
}));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc: (path: string) =>
    Promise.resolve({
      exists: () => path in access.docs,
      data: () => access.docs[path],
    }),
}));

const original = window.location;
const assign = vi.fn();

beforeEach(() => {
  assign.mockClear();
  clearStaffLearningAccessCache();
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

const openLearningTo = (accessLevel: 'public' | 'admin') => {
  access.docs = {
    'global_permissions_public/professional-learning': {
      enabled: true,
      accessLevel,
    },
  };
};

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
  ])('takes %s to the right page', async (_who, session, href) => {
    openLearningTo('public');
    render(<ReturnToAssignmentsButton session={session} />);
    fireEvent.click(await screen.findByRole('button'));
    expect(assign).toHaveBeenCalledWith(href);
  });

  const staffQuiz = {
    audience: 'staff' as const,
    plModuleId: 'staff-quiz-s1',
    plPartId: 'activity',
  };

  it('says Back to board and goes there for staff without Professional Learning', async () => {
    openLearningTo('admin');
    render(<ReturnToAssignmentsButton session={staffQuiz} />);
    const button = await screen.findByRole('button', { name: 'Back to board' });
    await waitFor(() => expect(button).not.toHaveClass('invisible'));
    fireEvent.click(button);
    expect(assign).toHaveBeenCalledWith('/');
  });

  it('keeps the button out of sight until it knows which page to name', async () => {
    openLearningTo('public');
    render(<ReturnToAssignmentsButton session={staffQuiz} />);
    expect(screen.getByRole('button', { hidden: true })).toHaveClass(
      'invisible'
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { hidden: true })).not.toHaveClass(
        'invisible'
      )
    );
    expect(screen.queryByText('Back to board')).toBeNull();
  });
});
