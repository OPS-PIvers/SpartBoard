import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { useFirestore } from './useFirestore';
import type { Dashboard } from '@/types';

vi.mock('firebase/firestore');
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('@/utils/viewAsTab', () => ({
  isViewAsTab: true,
  assertViewAsCanWrite: vi.fn(),
}));
vi.mock('@/utils/boardItemPicks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/boardItemPicks')>()),
  recordBoardItemPicks: vi.fn(),
}));

type Fn = ReturnType<typeof vi.fn>;

const miniApp = (id: string, html: string) =>
  ({
    id: `w-${id}`,
    type: 'miniApp',
    x: 0,
    y: 0,
    w: 1,
    h: 1,
    z: 1,
    flipped: false,
    config: { activeApp: { id, title: id, html } },
  }) as unknown as Dashboard['widgets'][number];

describe('useFirestore – shareDashboard in a View as tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (firestore.doc as unknown as Fn).mockReturnValue({});
    (firestore.collection as unknown as Fn).mockReturnValue({});
  });

  it('fills a slim Mini App from the viewed teacher’s library and keeps an inline one', async () => {
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => true,
      data: () => ({ html: '<p>full</p>' }),
    });
    (firestore.addDoc as unknown as Fn).mockResolvedValue({ id: 'sh1' });
    await renderHook(() =>
      useFirestore('target')
    ).result.current.shareDashboard(
      {
        id: 'b1',
        name: 'B',
        background: '',
        createdAt: 1,
        widgets: [miniApp('a', ''), miniApp('b', '<p>mine</p>')],
      },
      'copy',
      'Host'
    );
    expect(firestore.getDoc).toHaveBeenCalledTimes(1);
    const written = (firestore.addDoc as unknown as Fn).mock.calls[0][1] as {
      widgets: { config: { activeApp: { html: string } } }[];
    };
    expect(written.widgets.map((w) => w.config.activeApp.html)).toEqual([
      '<p>full</p>',
      '<p>mine</p>',
    ]);
  });
});
