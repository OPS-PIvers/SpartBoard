import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { StarterPackField } from '@/components/widgets/StarterPack/settingsFields';
import type { CustomRenderCtx } from '@/components/settings/schema/types';

const addToast = vi.fn();
const addDoc = vi.fn().mockRejectedValue(new Error('permission-denied'));

vi.mock('firebase/firestore', () => ({
  addDoc: (...args: unknown[]): unknown => addDoc(...args),
  collection: vi.fn(),
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u1' }, isAdmin: true }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ activeDashboard: { widgets: [] }, addToast }),
}));

const ctx = {
  id: 'f',
  labelId: 'l',
  widget: { id: 'w1', type: 'starter-pack' },
  t: (key: string) => key,
} as unknown as CustomRenderCtx;

describe('StarterPackField', () => {
  it.each(['savePersonal', 'saveGlobal'])(
    'toasts when %s is refused',
    async (label) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      addToast.mockClear();
      render(<StarterPackField ctx={ctx} />);
      fireEvent.click(
        screen.getByRole('button', {
          name: new RegExp(`\\.${label}(?!Hint)`),
        })
      );
      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          'widgetSettings.starter-pack.saveFailed',
          'error'
        )
      );
    }
  );
});
