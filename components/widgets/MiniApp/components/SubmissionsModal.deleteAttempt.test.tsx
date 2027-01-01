import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MiniAppSession } from '@/types';
import { SubmissionsModal } from './SubmissionsModal';

const h = vi.hoisted(() => ({
  flagOn: true,
  uid: 'teacher-1',
  attemptCount: 3,
  deletedAttempts: undefined as number[] | undefined,
  attemptDoc: { submittedAt: 77 } as { submittedAt: number } | undefined,
  addToast: vi.fn(),
  showConfirm: vi.fn(),
  deleteCall: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/utils/miniAppResults', () => ({
  deleteMiniAppAttempt: h.deleteCall,
  setMiniAppStudentResults: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  FieldPath: vi.fn(),
  getDoc: vi.fn(() => Promise.resolve({ data: () => h.attemptDoc })),
  getDocs: vi.fn(),
  onSnapshot: vi.fn((_q: unknown, next: (s: unknown) => void) => {
    next({
      docs: [
        {
          id: 'p1',
          data: () => ({
            submittedAt: 1,
            attemptCount: h.attemptCount,
            deletedAttempts: h.deletedAttempts,
          }),
        },
      ],
    });
    return () => undefined;
  }),
  orderBy: vi.fn(),
  query: vi.fn(),
  serverTimestamp: vi.fn(),
  Timestamp: { fromMillis: vi.fn() },
  updateDoc: vi.fn(),
  where: vi.fn(),
  writeBatch: vi.fn(),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: h.addToast, rosters: [] }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: h.showConfirm }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: h.uid },
    orgId: 'org',
    featurePermissions: [],
    canAccessFeature: (id: string) =>
      id === 'mini-app-delete-attempt' && h.flagOn,
  }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    byAssignmentPseudonym: new Map(),
    loading: false,
    error: null,
  }),
  formatStudentName: () => '',
}));

const session: MiniAppSession = {
  id: 's1',
  appId: 'app-1',
  appTitle: 'Fractions',
  appHtml: '',
  teacherUid: 'teacher-1',
  assignmentName: 'Fractions',
  status: 'active',
  createdAt: 0,
  resultsVersion: 2,
  attemptLimit: 3,
};

const renderMonitor = () =>
  render(
    <SubmissionsModal
      sessionId="s1"
      assignmentName="Fractions"
      session={session}
      view="monitor"
      onClose={vi.fn()}
    />
  );

const pick = (label: string) => {
  renderMonitor();
  fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
  fireEvent.click(screen.getByText('Delete attempt'));
  fireEvent.click(screen.getByText(label));
};

beforeEach(() => {
  vi.clearAllMocks();
  h.flagOn = true;
  h.uid = 'teacher-1';
  h.attemptCount = 3;
  h.deletedAttempts = undefined;
  h.attemptDoc = { submittedAt: 77 };
  h.showConfirm.mockResolvedValue(true);
  h.deleteCall.mockResolvedValue(undefined);
});

describe('Mini App monitor: Delete attempt', () => {
  it('deletes the picked attempt after confirming', async () => {
    pick('First attempt');
    await waitFor(() =>
      expect(h.addToast).toHaveBeenCalledWith(
        'First attempt deleted.',
        'success'
      )
    );
    expect(h.showConfirm).toHaveBeenCalledWith(
      expect.stringContaining('still counts toward the attempt limit'),
      expect.objectContaining({ title: 'Delete first attempt?' })
    );
    expect(h.deleteCall).toHaveBeenCalledWith({
      sessionId: 's1',
      responseKey: 'p1',
      attempt: 1,
      latest: 3,
      submittedAt: 77,
    });
  });

  it('names the attempt that really comes back when one was deleted before', async () => {
    h.deletedAttempts = [2];
    pick('Third attempt');
    await waitFor(() => expect(h.deleteCall).toHaveBeenCalled());
    expect(h.showConfirm).toHaveBeenCalledWith(
      expect.stringContaining('Their first attempt will come back'),
      expect.anything()
    );
  });

  it('does not offer an attempt that was deleted before', () => {
    h.deletedAttempts = [2];
    renderMonitor();
    fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }));
    fireEvent.click(screen.getByText('Delete attempt'));
    expect(screen.getByText('First attempt')).toBeVisible();
    expect(screen.queryByText('Second attempt')).toBeNull();
  });

  it('does not delete when the teacher cancels', async () => {
    h.showConfirm.mockResolvedValue(false);
    pick('Second attempt');
    await waitFor(() => expect(h.showConfirm).toHaveBeenCalled());
    expect(h.deleteCall).not.toHaveBeenCalled();
  });

  it('says an attempt that was already deleted is not saved', async () => {
    h.attemptDoc = undefined;
    pick('Second attempt');
    await waitFor(() =>
      expect(h.addToast).toHaveBeenCalledWith(
        'This attempt is no longer saved.',
        'error'
      )
    );
    expect(h.showConfirm).not.toHaveBeenCalled();
  });

  it.each([
    ['the preview is off', () => (h.flagOn = false)],
    ['the viewer does not own the assignment', () => (h.uid = 'other')],
    ['the student has one attempt', () => (h.attemptCount = 1)],
    ['only one attempt is left', () => (h.deletedAttempts = [1, 3])],
  ])('has no menu when %s', (_why, arrange) => {
    arrange();
    renderMonitor();
    expect(screen.getByText('Student 1')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Actions for/ })).toBeNull();
  });
});
