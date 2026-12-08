import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const fs = vi.hoisted(() => ({
  isAdmin: true,
  disableNetwork: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({ auth: {}, db: {}, isAuthBypass: false }));
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, cb: (u: unknown) => void) => {
    // Firebase calls back asynchronously, after the unsubscribe is returned.
    queueMicrotask(() => cb({ email: 'admin@example.com' }));
    return () => undefined;
  },
}));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  collection: () => ({}),
  getDocs: () => Promise.resolve({ docs: [] }),
  getDoc: () => Promise.resolve({ exists: () => fs.isAdmin }),
  disableNetwork: fs.disableNetwork,
  waitForPendingWrites: () => Promise.resolve(),
}));
const logError = vi.hoisted(() => vi.fn());
vi.mock('@/utils/logError', () => ({ logError }));

const loadPage = async () => {
  vi.resetModules();
  window.history.replaceState(null, '', '/playground-widget?type=clock');
  return (await import('./PlaygroundWidgetPage')).PlaygroundWidgetPage;
};

describe('PlaygroundWidgetPage gate', () => {
  beforeEach(() => {
    fs.isAdmin = true;
    fs.disableNetwork.mockReset();
    logError.mockReset();
  });
  afterEach(cleanup);

  it('shows a message instead of the widget when going offline fails', async () => {
    fs.disableNetwork.mockRejectedValue(new Error('offline failed'));
    const Page = await loadPage();
    render(<Page />);
    expect(
      await screen.findByText("This widget couldn't open. Reload the page.")
    ).toBeInTheDocument();
    expect(document.querySelector('[data-playground-widget-root]')).toBeNull();
    expect(logError).toHaveBeenCalledWith(
      'playground.widgetGate',
      expect.objectContaining({ message: 'offline failed' })
    );
  });

  it('turns away a signed-in teacher who is not an admin', async () => {
    fs.isAdmin = false;
    const Page = await loadPage();
    render(<Page />);
    expect(
      await screen.findByText('Only admins can open the Playground.')
    ).toBeInTheDocument();
    expect(fs.disableNetwork).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });
});
