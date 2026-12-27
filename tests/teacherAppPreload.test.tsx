import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';

const auth = vi.hoisted(() => {
  const state = { user: null as { uid: string } | null, loading: true };
  const listeners = new Set<() => void>();
  let snapshot = { ...state };
  return {
    read: () => snapshot,
    subscribe: (notify: () => void) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    signIn: () => {
      snapshot = { user: { uid: 'teacher-1' }, loading: false };
      listeners.forEach((notify) => notify());
    },
  };
});
const loaderMounts = vi.hoisted(() => vi.fn());
const teacherAppFetched = vi.hoisted(() => vi.fn());

vi.mock('@/config/firebase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/config/firebase')>()),
  isConfigured: true,
}));
vi.mock('@/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    ...React.useSyncExternalStore(auth.subscribe, auth.read),
    accessDeactivated: false,
    signInUnlicensed: false,
    roleUnconfirmed: false,
    isAdmin: false,
    signOut: () => Promise.resolve(),
  }),
}));
vi.mock('@/utils/teacherSession', () => ({
  hasStoredTeacherSession: () => true,
}));
vi.mock('@/components/common/PageLoader', () => ({
  PageLoader: () => {
    React.useLayoutEffect(() => {
      loaderMounts();
    }, []);
    return <p>loader</p>;
  },
}));
vi.mock('@/components/layout/TeacherApp', () => {
  teacherAppFetched();
  return { TeacherApp: () => <p>teacher app</p> };
});
vi.mock('@/components/layout/DashboardView', () => ({
  DashboardView: () => null,
}));

beforeEach(() => {
  loaderMounts.mockClear();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

it('opens the teacher app at sign-in without a second loader', async () => {
  const { default: App } = await import('@/App');
  render(<App />);
  expect(screen.getByText('loader')).toBeInTheDocument();
  expect(loaderMounts).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(teacherAppFetched).toHaveBeenCalled());
  await act(() => vi.dynamicImportSettled());

  act(() => auth.signIn());

  expect(screen.getByText('teacher app')).toBeInTheDocument();
  expect(loaderMounts).toHaveBeenCalledTimes(1);
});
