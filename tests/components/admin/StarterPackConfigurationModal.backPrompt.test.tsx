import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { StarterPackConfigurationModal } from '@/components/admin/StarterPackConfigurationModal';
import type { FeaturePermission } from '@/types';

const mocks = vi.hoisted(() => ({
  showConfirm: vi.fn().mockResolvedValue(false),
  dashboard: { activeDashboard: null, addToast: vi.fn() },
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => mocks.dashboard,
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: mocks.showConfirm }),
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  query: vi.fn(),
  doc: vi.fn(),
  addDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  onSnapshot: vi.fn(
    (
      _q: unknown,
      onNext: (snap: { forEach: (cb: (d: unknown) => void) => void }) => void
    ) => {
      onNext({
        forEach: (cb) =>
          cb({
            id: 'p1',
            data: () => ({
              name: 'Reading',
              icon: 'Wand2',
              color: 'indigo',
              gradeLevels: ['k-2'],
              isLocked: false,
              widgets: [],
            }),
          }),
      });
      return vi.fn();
    }
  ),
}));

const permission: FeaturePermission = {
  widgetType: 'starter-pack',
  accessLevel: 'public',
  betaUsers: [],
  enabled: true,
};

const openPack = async () => {
  render(
    <StarterPackConfigurationModal
      isOpen
      onClose={vi.fn()}
      permission={permission}
      onSave={vi.fn()}
    />
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Edit pack' }));
};

describe('StarterPackConfigurationModal Back', () => {
  it('does not ask to discard when nothing changed', async () => {
    await openPack();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    await screen.findByRole('button', { name: 'Edit pack' });
    expect(mocks.showConfirm).not.toHaveBeenCalled();
  });

  it('asks to discard after a change', async () => {
    await openPack();
    fireEvent.change(screen.getByPlaceholderText('e.g. Reading Workshop'), {
      target: { value: 'Writing' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    await waitFor(() => expect(mocks.showConfirm).toHaveBeenCalled());
  });
});
