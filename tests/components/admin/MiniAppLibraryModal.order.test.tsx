import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const mockShowConfirm = vi.fn().mockResolvedValue(true);
const mockAddToast = vi.fn();
const mockBuildings = [
  { id: 'high', name: 'Orono High School', gradeLabel: '9-12' },
];
const batchUpdate = vi.fn();

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: mockShowConfirm }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: mockAddToast }),
}));
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockBuildings,
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));

// An app was deleted earlier, so orders are 1 and 2 with only two apps left.
const apps = [
  {
    id: 'b',
    title: 'B',
    html: '<p>b</p>',
    buildings: [],
    order: 1,
    createdAt: 1,
  },
  {
    id: 'c',
    title: 'C',
    html: '<p>c</p>',
    buildings: [],
    order: 2,
    createdAt: 2,
  },
];

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  orderBy: vi.fn(() => ({})),
  doc: vi.fn((_db: unknown, _c: string, id: string) => ({ id })),
  setDoc: vi.fn().mockResolvedValue(undefined),
  deleteDoc: vi.fn().mockResolvedValue(undefined),
  writeBatch: vi.fn(() => ({
    update: (...args: unknown[]): void => {
      batchUpdate(...args);
    },
    commit: vi.fn().mockResolvedValue(undefined),
  })),
  onSnapshot: vi.fn(
    (
      _q: unknown,
      onNext: (snap: { docs: { id: string; data: () => unknown }[] }) => void
    ) => {
      onNext({ docs: apps.map((a) => ({ id: a.id, data: () => a })) });
      return vi.fn();
    }
  ),
}));

import { setDoc } from 'firebase/firestore';
import { MiniAppLibraryModal } from '@/components/admin/MiniAppLibraryModal';

describe('MiniAppLibraryModal ordering', () => {
  beforeEach(() => {
    (setDoc as unknown as Mock).mockClear();
    batchUpdate.mockClear();
  });

  it('gives a new app an order no existing app already holds', async () => {
    render(<MiniAppLibraryModal onClose={vi.fn()} />);
    fireEvent.click(await screen.findByText('New App'));
    fireEvent.change(
      screen.getByPlaceholderText('e.g. Vocabulary Flashcards'),
      {
        target: { value: 'D' },
      }
    );
    fireEvent.change(
      screen.getByPlaceholderText('Paste your HTML, CSS, and JS here…'),
      { target: { value: '<p>d</p>' } }
    );
    fireEvent.click(screen.getByText('Publish App'));

    await waitFor(() => expect(setDoc).toHaveBeenCalled());
    const [, written] = (setDoc as unknown as Mock).mock.calls[0] as [
      unknown,
      { order: number },
    ];
    expect(apps.map((a) => a.order)).not.toContain(written.order);
  });

  it('renumbers the list when two apps already share an order, so Move up takes effect', async () => {
    apps[1].order = 1;
    render(<MiniAppLibraryModal onClose={vi.fn()} />);
    const ups = await screen.findAllByTitle('Move up');
    fireEvent.click(ups[1]);

    await waitFor(() => expect(batchUpdate).toHaveBeenCalled());
    const orders = new Map(
      batchUpdate.mock.calls.map((c) => [
        (c[0] as { id: string }).id,
        (c[1] as { order: number }).order,
      ])
    );
    expect(orders.get('c')).toBeLessThan(orders.get('b') as number);
    apps[1].order = 2;
  });
});
