import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import * as firestore from 'firebase/firestore';
import { SmartNotebookWidget } from './Widget';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useStorage } from '@/hooks/useStorage';
import {
  offerImportHandoff,
  resetImportHandoffsForTest,
} from '@/components/import/importHandoff';
import type { WidgetData } from '@/types';

vi.mock('@/context/useAuth');
vi.mock('@/context/useDashboard');
vi.mock('@/hooks/useStorage');
vi.mock('firebase/firestore');
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/hooks/useSharedBoardItem', () => ({
  useSharedBoardItem: () => ({ status: 'off', item: null }),
  useSharedBoardItemPublisher: () => undefined,
}));
vi.mock('@/context/dashboardCanvasStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/context/dashboardCanvasStore')>()),
  useActiveBoardLinkedShareId: () => null,
}));
const readPageSource = vi.hoisted(() => vi.fn());
vi.mock('@/utils/import/pageImages', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/import/pageImages')>()),
  readPageSource,
}));

const widget = {
  id: 'w1',
  type: 'smartNotebook',
  config: { activeNotebookId: null },
  w: 600,
  h: 500,
  x: 0,
  y: 0,
  z: 0,
  flipped: false,
} as unknown as WidgetData;

describe('slides handed to a Notebook', () => {
  const onCancelled = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    resetImportHandoffsForTest();
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: () => 'blob:x',
        revokeObjectURL: () => undefined,
      })
    );
    (useAuth as unknown as Mock).mockReturnValue({
      user: { uid: 'u' },
      canAccessFeature: () => true,
      featurePermissions: [],
    });
    (useDashboard as unknown as Mock).mockReturnValue({
      updateWidget: vi.fn(),
      addToast: vi.fn(),
    });
    (useStorage as unknown as Mock).mockReturnValue({ uploadFile: vi.fn() });
    (firestore.onSnapshot as unknown as Mock).mockImplementation(
      (_q: unknown, cb: (s: { docs: unknown[] }) => void) => {
        cb({ docs: [] });
        return vi.fn();
      }
    );
  });

  const hand = async () => {
    offerImportHandoff({
      widgetId: 'w1',
      widgetType: 'smartNotebook',
      target: 'notebook',
      source: { file: new File(['x'], 'deck.pdf') },
      onCancelled,
    });
    await act(async () => {
      render(<SmartNotebookWidget widget={widget} />);
      await Promise.resolve();
    });
  };

  it('cancels the import when the slide review is closed', async () => {
    readPageSource.mockResolvedValue({
      pages: [{ blob: new Blob(['a']), width: 1, height: 1, text: '' }],
      warnings: [],
    });
    await hand();
    const close = await screen.findByRole('button', {
      name: 'Close import wizard',
    });
    expect(onCancelled).not.toHaveBeenCalled();
    fireEvent.click(close);
    expect(onCancelled).toHaveBeenCalledTimes(1);
  });

  it('cancels the import when the slides cannot be read', async () => {
    readPageSource.mockRejectedValue(new Error('broken file'));
    await hand();
    await vi.waitFor(() => expect(onCancelled).toHaveBeenCalledTimes(1));
  });
});
