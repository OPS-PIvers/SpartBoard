import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { setDoc } from 'firebase/firestore';
import { DashboardTemplatesManager } from '@/components/admin/DashboardTemplatesManager';

const mocks = vi.hoisted(() => ({
  emit: (_name: string): void => undefined,
  addToast: vi.fn(),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { email: 'a@b.c' }, canAccessFeature: () => true }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: mocks.addToast }),
}));
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => [],
}));
vi.mock('@/hooks/useTemplateStore', () => ({
  mockTemplateStore: { save: vi.fn(), remove: vi.fn() },
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  query: vi.fn(),
  orderBy: vi.fn(),
  doc: vi.fn(),
  deleteDoc: vi.fn(),
  addDoc: vi.fn(),
  setDoc: vi.fn().mockResolvedValue(undefined),
  onSnapshot: vi.fn(
    (
      _q: unknown,
      onNext: (snap: { docs: { id: string; data: () => unknown }[] }) => void
    ) => {
      mocks.emit = (name) =>
        onNext({
          docs: [
            {
              id: 't1',
              data: () => ({
                name,
                description: '',
                widgets: [],
                tags: [],
                targetBuildings: [],
                enabled: true,
                accessLevel: 'public',
              }),
            },
          ],
        });
      mocks.emit('Old name');
      return vi.fn();
    }
  ),
}));

const setDocMock = setDoc as unknown as Mock;

describe('DashboardTemplatesManager live updates', () => {
  beforeEach(() => setDocMock.mockClear());

  it('shows a rename made by another admin', () => {
    render(<DashboardTemplatesManager />);
    act(() => mocks.emit('New name'));
    expect(screen.getByDisplayValue('New name')).toBeTruthy();
  });

  it('keeps that rename when saving an unrelated unsaved edit', async () => {
    render(<DashboardTemplatesManager />);
    fireEvent.change(screen.getByPlaceholderText('Add description…'), {
      target: { value: 'Mine' },
    });
    act(() => mocks.emit('New name'));
    fireEvent.click(screen.getByTitle('Save changes'));

    await waitFor(() => expect(setDocMock).toHaveBeenCalled());
    expect(setDocMock.mock.calls[0][1]).toMatchObject({
      name: 'New name',
      description: 'Mine',
    });
    await waitFor(() =>
      expect(screen.getByTitle('No changes to save')).toBeTruthy()
    );
  });

  it('keeps an edit made while a save is in flight', async () => {
    let finish: () => void = () => undefined;
    setDocMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    render(<DashboardTemplatesManager />);
    const description = screen.getByPlaceholderText('Add description…');
    fireEvent.change(description, { target: { value: 'First' } });
    fireEvent.click(screen.getByTitle('Save changes'));
    fireEvent.change(description, { target: { value: 'Second' } });
    await act(async () => {
      finish();
      await Promise.resolve();
    });

    expect(screen.getByDisplayValue('Second')).toBeTruthy();
    expect(screen.getByTitle('Save changes')).toBeTruthy();
  });
});
