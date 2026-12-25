import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ConnectedAppsSection } from '@/components/settingsModal/sections/ConnectedAppsSection';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
  }),
}));
vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn((_q: unknown, _next: unknown, fail: (e: Error) => void) => {
    queueMicrotask(() => fail(new Error('permission-denied')));
    return () => undefined;
  }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'u1' },
    canAccessFeature: (id: string) => id === 'claude-connector',
  }),
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

describe('ConnectedAppsSection', () => {
  it('does not claim Claude is disconnected when the grants read is refused', async () => {
    render(<ConnectedAppsSection />);
    expect((await screen.findByRole('alert')).textContent).toBe(
      "Couldn't check whether Claude is connected. Refresh to try again."
    );
    expect(screen.queryByText('Claude is not connected')).toBeNull();
  });
});
