import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Station } from '@/types';
import { SavedPresetsPanel } from './SavedPresetsPanel';

const h = vi.hoisted(() => ({
  deleteFile: vi.fn(),
  saveWidgetPreset: vi.fn(),
  dashboards: [] as unknown[],
}));
const station = (id: string, imageUrl: string): Station => ({
  id,
  title: id,
  color: '#fff',
  order: 0,
  imageUrl,
});
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    saveWidgetPreset: h.saveWidgetPreset,
    savedWidgetPresets: {
      stations: {
        savedLibrary: [
          {
            id: 'p1',
            name: 'Labs',
            createdAt: 0,
            stations: [
              {
                id: 'a',
                title: 'a',
                color: '#fff',
                order: 0,
                imageUrl: 'here',
              },
              {
                id: 'b',
                title: 'b',
                color: '#fff',
                order: 1,
                imageUrl: 'other',
              },
              {
                id: 'c',
                title: 'c',
                color: '#fff',
                order: 2,
                imageUrl: 'none',
              },
            ],
          },
        ],
      },
    },
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn(), dashboards: h.dashboards }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showConfirm: () => Promise.resolve(true),
    showPrompt: vi.fn(),
  }),
}));
vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => ({ deleteFile: h.deleteFile }),
}));

describe('SavedPresetsPanel delete', () => {
  beforeEach(() => {
    h.deleteFile.mockReset().mockResolvedValue(undefined);
    h.dashboards = [
      {
        id: 'd2',
        widgets: [
          { type: 'stations', config: { stations: [station('x', 'other')] } },
          { type: 'text', config: {} },
        ],
      },
    ];
  });

  it('keeps pictures the stations on this or another board still use', async () => {
    render(
      <SavedPresetsPanel stations={[station('z', 'here')]} onLoad={vi.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: /delete/i }));
    await waitFor(() => expect(h.deleteFile).toHaveBeenCalled());
    expect(h.deleteFile.mock.calls).toEqual([['none']]);
  });
});
