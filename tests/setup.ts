import '@testing-library/jest-dom/vitest';
import { beforeEach, vi } from 'vitest';
import '@/i18n';
import { mockPointerEvent, mockCanvasGetContext } from './testHelpers/mocks';

vi.stubEnv('VITE_FIREBASE_API_KEY', '');

window.PointerEvent = mockPointerEvent();

Element.prototype.setPointerCapture = vi.fn();
Element.prototype.releasePointerCapture = vi.fn();
Element.prototype.hasPointerCapture = vi.fn();

global.ResizeObserver = class ResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
};

delete (window as { matchMedia?: unknown }).matchMedia;

HTMLCanvasElement.prototype.getContext = mockCanvasGetContext();
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showAlert: vi.fn().mockResolvedValue(undefined),
    showConfirm: vi.fn().mockResolvedValue(true),
    showPrompt: vi.fn().mockResolvedValue(null),
  }),
}));

vi.mock('@/config/firebase', () => {
  const app = {};
  const db = {};
  const storage = {};
  const functions = {};
  const auth = {
    onAuthStateChanged: vi.fn(),
    signInWithPopup: vi.fn(),
    signOut: vi.fn(),
    authStateReady: vi.fn().mockResolvedValue(undefined),
  };
  return {
    isConfigured: false,
    isAuthBypass: false,
    isEmulatorBackend: false,
    app,
    db,
    auth,
    storage,
    functions,
    GOOGLE_DRIVE_FILE_SCOPE: 'https://www.googleapis.com/auth/drive.file',
    GOOGLE_OAUTH_SCOPES: ['https://www.googleapis.com/auth/drive.file'],
    GOOGLE_SHEETS_SCOPE: 'https://www.googleapis.com/auth/spreadsheets',
    GOOGLE_CALENDAR_READONLY_SCOPE:
      'https://www.googleapis.com/auth/calendar.readonly',
    googleProvider: {},
  };
});

beforeEach(async () => {
  const { resetDriveRequestStateForTests } =
    await import('@/utils/driveRequest');
  resetDriveRequestStateForTests();
});
