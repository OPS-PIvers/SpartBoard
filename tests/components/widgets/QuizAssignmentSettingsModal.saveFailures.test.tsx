import type { ContextType } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { QuizAssignmentSettingsModal } from '@/components/widgets/QuizWidget/components/QuizAssignmentSettingsModal';
import { AuthContext } from '@/context/AuthContextValue';
import { DashboardContext } from '@/context/DashboardContextValue';
import type { QuizAssignment } from '@/types';

vi.mock('@/utils/quizPasswords', async (original) => ({
  ...(await original<typeof import('@/utils/quizPasswords')>()),
  loadQuizPasswordEdit: () =>
    Promise.resolve({
      available: true,
      saved: { password: 'old', students: {} },
    }),
  assignPasswordsFromSaved: () => ({ everyone: 'old', groups: [] }),
  editPasswordsRequest: () => ({ assignmentId: 'a1', password: 'new' }),
  saveQuizPasswords: () => Promise.reject(new Error('offline')),
}));

it('tells the teacher when the new password was not saved', async () => {
  const addToast = vi.fn();
  const onClose = vi.fn();
  const assignment = {
    id: 'a1',
    quizId: 'q1',
    quizTitle: 'Quiz',
    teacherUid: 't1',
    code: 'ABC',
    status: 'paused',
    sessionMode: 'student',
    sessionOptions: {},
    className: 'Period 1',
    periodNames: ['P1'],
  } as unknown as QuizAssignment;
  render(
    <AuthContext.Provider
      value={
        {
          user: { uid: 't1' },
          canAccessFeature: (id: string) => id === 'assignment-passwords',
        } as unknown as ContextType<typeof AuthContext>
      }
    >
      <DashboardContext.Provider
        value={{ addToast } as unknown as ContextType<typeof DashboardContext>}
      >
        <QuizAssignmentSettingsModal
          assignment={assignment}
          rosters={[]}
          onSave={vi.fn().mockResolvedValue(undefined)}
          onClose={onClose}
        />
      </DashboardContext.Provider>
    </AuthContext.Provider>
  );
  await waitFor(() => expect(screen.getAllByText(/password/i)).not.toEqual([]));
  fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
  await waitFor(() =>
    expect(addToast).toHaveBeenCalledWith(
      expect.stringMatching(/password was not saved/),
      'error'
    )
  );
  expect(onClose).toHaveBeenCalled();
});
