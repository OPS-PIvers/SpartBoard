import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MiniAppAssignment } from '@/types';
import { miniAppAssignedInput } from '@/utils/assignedAdapters';
import { miniAppRowResponses } from '@/components/widgets/MiniApp/utils/miniAppAssignedResponses';
import { RunAssignedTab } from './RunAssignedTab';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import {
  DashboardContext,
  type DashboardContextValue,
} from '@/context/DashboardContextValue';

const listeners = vi.hoisted(() => [] as Array<(e: Error) => void>);
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string) => path,
  doc: vi.fn(),
  onSnapshot: (_q: unknown, _next: unknown, error: (e: Error) => void) => {
    listeners.push(error);
    return () => undefined;
  },
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    featurePermissions: [],
    canAccessFeature: () => false,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/hooks/useAssignmentClassActions', () => ({
  useAssignmentClassActions: () => ({}),
}));

const assignment: MiniAppAssignment = {
  id: 'a1',
  sessionId: 's1',
  appId: 'app1',
  appTitle: 'Fractions app',
  assignmentName: 'Fractions app',
  teacherUid: 't1',
  status: 'active',
  createdAt: Date.now() - 3 * 86_400_000,
  updatedAt: Date.now(),
  mode: 'submissions',
};

describe('RunAssignedTab student-work listener error', () => {
  it('does not report a count', () => {
    render(
      <AuthContext.Provider value={{} as AuthContextType}>
        <DashboardContext.Provider value={{} as DashboardContextValue}>
          <RunAssignedTab<MiniAppAssignment>
            assignments={[assignment]}
            loading={false}
            rosters={[]}
            collections={{
              sessionCollection: 'mini_app_sessions',
              assignmentCollection: 'miniapp_assignments',
            }}
            lifecycle={{ end: vi.fn(), reopen: vi.fn() }}
            tourWidgetType="miniApp"
            emptyTitle="Nothing active"
            emptySub="Assign a mini app from the Library."
            title={(a) => a.assignmentName}
            viewOnly={() => false}
            toInput={miniAppAssignedInput}
            responsesPath={(a) =>
              `mini_app_sessions/${a.sessionId}/submissions`
            }
            toResponses={miniAppRowResponses}
            fallbackPrimary={() => null}
            menu={() => []}
            replacedMenuIds={[]}
          />
        </DashboardContext.Provider>
      </AuthContext.Provider>
    );
    expect(listeners.length).toBeGreaterThan(0);
    act(() => listeners.forEach((fail) => fail(new Error('denied'))));
    expect(screen.getByText('Fractions app')).toBeTruthy();
    expect(screen.queryByText(/submitted/i)).toBeNull();
  });
});
