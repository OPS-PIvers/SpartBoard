import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { useFirestore } from './useFirestore';
import type { Dashboard } from '@/types';
import { sharedBoardBaseline } from '@/utils/sharedBoardMerge';

vi.mock('firebase/firestore');
vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: false,
  auth: {
    currentUser: { getIdTokenResult: () => Promise.resolve({ claims: {} }) },
  },
}));
const recordPicks = vi.hoisted(() => vi.fn());
vi.mock('@/utils/boardItemPicks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/boardItemPicks')>()),
  recordBoardItemPicks: recordPicks,
}));

type Fn = ReturnType<typeof vi.fn>;

const board: Dashboard = {
  id: 'b1',
  name: 'B',
  background: '',
  widgets: [],
  createdAt: 1,
};

const mockTx = (existing: Record<string, unknown> | null) => {
  const tx = {
    get: vi.fn().mockResolvedValue({
      exists: () => existing !== null,
      data: () => existing ?? undefined,
    }),
    set: vi.fn(),
  };
  (firestore.runTransaction as unknown as Fn).mockImplementation(
    (_db: unknown, fn: (t: typeof tx) => Promise<void>) => fn(tx)
  );
  return tx;
};

const shareFixed = (user: string) =>
  renderHook(() => useFirestore(user)).result.current.shareDashboard(
    board,
    'synced',
    'Host',
    undefined,
    'L1',
    'L1_b1'
  );

describe('useFirestore – shareDashboard with a fixed share id', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (firestore.doc as unknown as Fn).mockReturnValue({});
    (firestore.collection as unknown as Fn).mockReturnValue({});
  });

  it('writes the share when no doc has the id', async () => {
    const tx = mockTx(null);
    await expect(shareFixed('host')).resolves.toBe('L1_b1');
    expect(tx.set).toHaveBeenCalledTimes(1);
  });

  it('stamps the sharer’s district, not one a copied board carries', async () => {
    const tx = mockTx(null);
    await renderHook(() => useFirestore('host')).result.current.shareDashboard(
      { ...board, orgId: 'lakeview' } as Dashboard,
      'copy',
      'Host',
      undefined,
      undefined,
      'S1'
    );
    expect(tx.set.mock.calls[0][1]).toMatchObject({ orgId: 'orono' });
  });

  it('fills a slim Mini App with its full html in the shared board', async () => {
    const tx = mockTx(null);
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => true,
      data: () => ({ html: '<p>full</p>' }),
    });
    const miniApp = (config: Record<string, unknown>) =>
      ({
        id: 'w',
        type: 'miniApp',
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        z: 1,
        flipped: false,
        config,
      }) as unknown as Dashboard['widgets'][number];
    const slim = {
      ...board,
      widgets: [miniApp({ activeApp: { id: 'a', title: 'A', html: '' } })],
    };
    await renderHook(() => useFirestore('host')).result.current.shareDashboard(
      slim,
      'copy',
      'Host',
      undefined,
      undefined,
      'S1'
    );
    const written = tx.set.mock.calls[0][1] as {
      widgets: { config: { activeApp: { html: string } } }[];
    };
    expect(written.widgets[0].config.activeApp.html).toBe('<p>full</p>');
    expect(slim.widgets[0].config).toEqual({
      activeApp: { id: 'a', title: 'A', html: '' },
    });
  });

  it('always writes shareConnections on a new share, empty when the board has none', async () => {
    const tx = mockTx(null);
    await shareFixed('host');
    expect(tx.set.mock.calls[0][1]).toHaveProperty('shareConnections', []);
    const follow = {
      id: 'c1',
      kind: 'follow',
      leaderId: 'a',
      followerId: 'b',
    } as const;
    const withOne: Dashboard = { ...board, connections: [follow] };
    const tx2 = mockTx(null);
    await renderHook(() => useFirestore('host')).result.current.shareDashboard(
      withOne,
      'synced',
      'Host',
      undefined,
      'L1',
      'L1_b1'
    );
    expect(tx2.set.mock.calls[0][1]).toHaveProperty('shareConnections', [
      follow,
    ]);
  });

  it('accepts a doc this user already wrote, as a second tab does', async () => {
    const tx = mockTx({ originalAuthor: 'host' });
    await expect(shareFixed('host')).resolves.toBe('L1_b1');
    expect(tx.set).not.toHaveBeenCalled();
  });

  it('refuses a doc another user wrote at the id and writes nothing', async () => {
    const tx = mockTx({ originalAuthor: 'attacker' });
    await expect(shareFixed('host')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(tx.set).not.toHaveBeenCalled();
  });

  it('refuses a doc with no recorded author', async () => {
    mockTx({});
    await expect(shareFixed('host')).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});

describe('useFirestore – shareDashboard records the board’s items as the host’s picks', () => {
  const withItems: Dashboard = {
    ...board,
    widgets: [
      {
        id: 'w1',
        type: 'quiz',
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        z: 1,
        flipped: false,
        config: { selectedQuizId: 'q1' },
      },
      {
        id: 'w2',
        type: 'clock',
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        z: 2,
        flipped: false,
        config: {},
      },
    ] as Dashboard['widgets'],
  };
  const share = (
    dashboard: Dashboard,
    mode: 'synced' | 'copy' = 'synced',
    shareId?: string
  ) =>
    renderHook(() => useFirestore('host')).result.current.shareDashboard(
      dashboard,
      mode,
      'Host',
      undefined,
      shareId ? 'L1' : undefined,
      shareId
    );

  beforeEach(() => {
    vi.clearAllMocks();
    (firestore.doc as unknown as Fn).mockReturnValue({});
    (firestore.collection as unknown as Fn).mockReturnValue({});
    (firestore.addDoc as unknown as Fn).mockResolvedValue({ id: 'new-share' });
  });

  it('on a new live share', async () => {
    await expect(share(withItems)).resolves.toBe('new-share');
    expect(recordPicks).toHaveBeenCalledWith('host', 'new-share', ['quiz_q1']);
    mockTx(null);
    await share(withItems, 'synced', 'L1_b1');
    expect(recordPicks).toHaveBeenLastCalledWith('host', 'L1_b1', ['quiz_q1']);
  });

  it('keeps a never-shared board item whose widget carries a stale stamp', async () => {
    await share({
      ...withItems,
      widgets: [
        {
          ...withItems.widgets[0],
          config: { selectedQuizId: 'q1', selectedQuizOwnerUid: 'old-host' },
        },
      ] as Dashboard['widgets'],
    });
    expect(recordPicks).toHaveBeenCalledWith('host', 'new-share', ['quiz_q1']);
  });

  it('not for a Copy link or a share another tab already wrote', async () => {
    await share(withItems, 'copy');
    mockTx({ originalAuthor: 'host' });
    await share(withItems, 'synced', 'L1_b1');
    await Promise.resolve();
    expect(recordPicks).not.toHaveBeenCalled();
  });

  it('carries only a collaborator’s own picks when they share a joined board again', async () => {
    const joined = {
      ...withItems,
      linkedShareId: 'other',
      linkedShareRole: 'collaborator' as const,
    };
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => true,
      data: () => ({ items: ['quiz_mine'] }),
    });
    await share(joined);
    await vi.waitFor(() =>
      expect(recordPicks).toHaveBeenCalledWith('host', 'new-share', [
        'quiz_mine',
      ])
    );
    recordPicks.mockClear();
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
    await share(joined);
    await vi.waitFor(() =>
      expect(recordPicks).toHaveBeenCalledWith('host', 'new-share', [])
    );
    expect(recordPicks).not.toHaveBeenCalledWith(
      'host',
      'new-share',
      expect.arrayContaining(['quiz_q1'])
    );
  });

  it('carries the old share’s picks, not the widgets, when the host shares a live or ended board again', async () => {
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => true,
      data: () => ({ items: ['flashcards_f1'] }),
    });
    for (const linkedShareEnded of [false, true]) {
      recordPicks.mockClear();
      await share({
        ...withItems,
        linkedShareId: 'old',
        linkedShareRole: 'owner',
        linkedShareEnded,
      });
      await vi.waitFor(() =>
        expect(recordPicks).toHaveBeenCalledWith('host', 'new-share', [
          'flashcards_f1',
        ])
      );
    }
  });

  it('falls back to the board’s own items when the old share has no picks doc, but not for an empty one', async () => {
    const dashboard: Dashboard = {
      ...withItems,
      widgets: [
        ...withItems.widgets,
        {
          ...withItems.widgets[0],
          id: 'w3',
          config: { selectedQuizId: 'theirs', selectedQuizOwnerUid: 'co' },
        },
        {
          ...withItems.widgets[0],
          id: 'w4',
          type: 'activity-wall',
          config: { activeActivityId: 'wall-placed-by-anyone' },
        },
      ] as Dashboard['widgets'],
      linkedShareId: 'old',
      linkedShareRole: 'owner',
    };
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
    await share(dashboard);
    await vi.waitFor(() =>
      expect(recordPicks).toHaveBeenCalledWith('host', 'new-share', ['quiz_q1'])
    );
    recordPicks.mockClear();
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => true,
      data: () => ({ items: [] }),
    });
    await share(dashboard);
    await vi.waitFor(() =>
      expect(recordPicks).toHaveBeenCalledWith('host', 'new-share', [])
    );
  });

  it('with share content safeguards on, never turns the board’s own items into picks', async () => {
    const dashboard: Dashboard = {
      ...withItems,
      linkedShareId: 'old',
      linkedShareRole: 'owner',
    };
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
    await renderHook(() =>
      useFirestore('host', false)
    ).result.current.shareDashboard(dashboard, 'synced', 'Host');
    await vi.waitFor(() =>
      expect(recordPicks).toHaveBeenCalledWith('host', 'new-share', [])
    );
  });
});

describe('useFirestore – shares record the host’s board id', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (firestore.doc as unknown as Fn).mockReturnValue({});
    (firestore.collection as unknown as Fn).mockReturnValue({});
    (firestore.addDoc as unknown as Fn).mockResolvedValue({ id: 'new-share' });
    (firestore.updateDoc as unknown as Fn).mockResolvedValue(undefined);
  });

  it('writes it on a new Synced or View-Only share', async () => {
    const tx = mockTx(null);
    await shareFixed('host');
    expect(tx.set.mock.calls[0][1]).toHaveProperty('hostDashboardId', 'b1');
    const hook = renderHook(() => useFirestore('host')).result.current;
    await hook.shareDashboard(board, 'view-only', 'Host');
    const added = (firestore.addDoc as unknown as Fn).mock
      .calls[0][1] as unknown;
    expect(added).toHaveProperty('hostDashboardId', 'b1');
  });

  it('leaves it off a copy share', async () => {
    const hook = renderHook(() => useFirestore('host')).result.current;
    await hook.shareDashboard(board, 'copy', 'Host');
    const added = (firestore.addDoc as unknown as Fn).mock
      .calls[0][1] as unknown;
    expect(added).not.toHaveProperty('hostDashboardId');
  });

  it('the host’s mirror write without a transaction leaves it as is', async () => {
    const hook = renderHook(() => useFirestore('host')).result.current;
    await hook.mirrorSharedBoard('s1', {
      ...board,
      linkedShareId: 's1',
      linkedShareRole: 'owner',
    });
    const patch = (firestore.updateDoc as unknown as Fn).mock
      .calls[0][1] as unknown;
    expect(patch).not.toHaveProperty('hostDashboardId');
  });

  it('the host’s mirror write does not stamp a share with no intended mode', async () => {
    const update = vi.fn();
    (firestore.runTransaction as unknown as Fn).mockImplementation(
      (_db: unknown, fn: (t: unknown) => Promise<unknown>) =>
        fn({
          get: () =>
            Promise.resolve({
              exists: () => true,
              data: () => ({ widgets: [] }),
            }),
          update,
        })
    );
    const hook = renderHook(() => useFirestore('host')).result.current;
    const hosts: Dashboard = {
      ...board,
      linkedShareId: 's1',
      linkedShareRole: 'owner',
    };
    await hook.mirrorSharedBoard('s1', hosts, sharedBoardBaseline(hosts));
    expect(update.mock.calls[0][1]).not.toHaveProperty('hostDashboardId');
  });

  it('the host’s mirror write stamps it in the transaction too', async () => {
    const update = vi.fn();
    (firestore.runTransaction as unknown as Fn).mockImplementation(
      (_db: unknown, fn: (t: unknown) => Promise<unknown>) =>
        fn({
          get: () =>
            Promise.resolve({
              exists: () => true,
              data: () => ({ widgets: [], intendedMode: 'synced' }),
            }),
          update,
        })
    );
    const hook = renderHook(() => useFirestore('host')).result.current;
    const hosts: Dashboard = {
      ...board,
      linkedShareId: 's1',
      linkedShareRole: 'owner',
    };
    await hook.mirrorSharedBoard('s1', hosts, sharedBoardBaseline(hosts));
    expect(update.mock.calls[0][1]).toHaveProperty('hostDashboardId', 'b1');
  });

  it('a collaborator’s mirror write leaves it as is', async () => {
    const update = vi.fn();
    (firestore.runTransaction as unknown as Fn).mockImplementation(
      (_db: unknown, fn: (t: unknown) => Promise<unknown>) =>
        fn({
          get: () =>
            Promise.resolve({
              exists: () => true,
              data: () => ({ widgets: [], hostDashboardId: 'host-board' }),
            }),
          update,
        })
    );
    const hook = renderHook(() => useFirestore('collab')).result.current;
    const mine: Dashboard = {
      ...board,
      id: 'collab-board',
      linkedShareId: 's1',
      linkedShareRole: 'collaborator',
    };
    await hook.mirrorSharedBoard('s1', mine, sharedBoardBaseline(mine));
    expect(update.mock.calls[0][1]).not.toHaveProperty('hostDashboardId');
    await hook.mirrorSharedBoard('s1', mine);
    const patch = (firestore.updateDoc as unknown as Fn).mock
      .calls[0][1] as unknown;
    expect(patch).not.toHaveProperty('hostDashboardId');
  });

  it('a synced mirror push keeps the Mini App html filled in', async () => {
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => true,
      data: () => ({ html: '<p>full</p>' }),
    });
    const slim = {
      ...board,
      widgets: [
        {
          id: 'w',
          type: 'miniApp',
          x: 0,
          y: 0,
          w: 1,
          h: 1,
          z: 1,
          flipped: false,
          config: { activeApp: { id: 'a', title: 'A', html: '' } },
        },
      ],
    } as unknown as Dashboard;
    await renderHook(() =>
      useFirestore('host')
    ).result.current.mirrorSharedBoard('s1', slim);
    const patch = (firestore.updateDoc as unknown as Fn).mock.calls[0][1] as {
      widgets: { config: { activeApp: { html: string } } }[];
    };
    expect(patch.widgets[0].config.activeApp.html).toBe('<p>full</p>');
  });

  const slimMiniApp = (id = 'a') =>
    ({
      id: 'w',
      type: 'miniApp',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      z: 1,
      flipped: false,
      config: { activeApp: { id, title: 'A', html: '' } },
    }) as unknown as Dashboard['widgets'][number];

  it('a mirror push leaves the share’s district stamp alone', async () => {
    await renderHook(() =>
      useFirestore('host2')
    ).result.current.mirrorSharedBoard('s2', {
      ...board,
      orgId: 'lakeview',
    } as Dashboard);
    const patch: unknown = (firestore.updateDoc as unknown as Fn).mock
      .calls[0][1];
    expect(patch).toHaveProperty('name', 'B');
    expect(patch).not.toHaveProperty('orgId');
  });

  it('a mirror push still writes when a library read rejects', async () => {
    (firestore.getDoc as unknown as Fn).mockRejectedValue(new Error('denied'));
    await renderHook(() =>
      useFirestore('host2')
    ).result.current.mirrorSharedBoard('s2', {
      ...board,
      widgets: [slimMiniApp('x1')],
    });
    expect(firestore.updateDoc as unknown as Fn).toHaveBeenCalledTimes(1);
  });

  it('a substitute share with a 600k hydrated app still writes within the doc budget', async () => {
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => true,
      data: () => ({ html: 'x'.repeat(600_000) }),
    });
    (firestore.addDoc as unknown as Fn).mockResolvedValue({ id: 'sub1' });
    const id = await renderHook(() =>
      useFirestore('host3')
    ).result.current.shareSubstituteDashboard({
      dashboard: { ...board, widgets: [slimMiniApp('big1')] },
      expiresAt: 1,
      buildingId: 'b',
    });
    expect(id).toBe('sub1');
    const written: unknown = (firestore.addDoc as unknown as Fn).mock
      .calls[0][1];
    expect(written).toMatchObject({ orgId: 'orono' });
    expect(
      new TextEncoder().encode(JSON.stringify(written)).length
    ).toBeLessThan(1_000_000);
  });

  it('a collaborator without the app keeps the share’s html on a mirror push', async () => {
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
    const update = vi.fn();
    const shared = {
      ...slimMiniApp('theirs'),
      config: { activeApp: { id: 'theirs', title: 'A', html: '<p>share</p>' } },
    };
    (firestore.runTransaction as unknown as Fn).mockImplementation(
      (_db: unknown, fn: (t: unknown) => Promise<unknown>) =>
        fn({
          get: () =>
            Promise.resolve({
              exists: () => true,
              data: () => ({ widgets: [shared] }),
            }),
          update,
        })
    );
    const mine: Dashboard = {
      ...board,
      widgets: [slimMiniApp('theirs')],
      linkedShareId: 's1',
      linkedShareRole: 'collaborator',
    };
    await renderHook(() =>
      useFirestore('collab2')
    ).result.current.mirrorSharedBoard('s1', mine, {
      ...sharedBoardBaseline(mine),
      widgets: [],
    });
    const patch = update.mock.calls[0][1] as {
      widgets: { config: { activeApp: { html: string } } }[];
    };
    expect(patch.widgets[0].config.activeApp.html).toBe('<p>share</p>');
  });

  it.each([
    ['PLC', 'plc1', undefined],
    ['linked collection', undefined, 'L1'],
  ])(
    'a %s share fills a slim app and keeps an inline one',
    async (_n, plcId, linkId) => {
      const tx = mockTx(null);
      (firestore.getDoc as unknown as Fn).mockResolvedValue({
        exists: () => true,
        data: () => ({ html: '<p>full</p>' }),
      });
      const inline = {
        ...slimMiniApp('b'),
        id: 'w2',
        config: { activeApp: { id: 'b', title: 'B', html: '<p>mine</p>' } },
      };
      await renderHook(() =>
        useFirestore('host4')
      ).result.current.shareDashboard(
        { ...board, widgets: [slimMiniApp('a'), inline] },
        'synced',
        'Host',
        plcId,
        linkId,
        'S9'
      );
      const written = tx.set.mock.calls[0][1] as {
        widgets: { config: { activeApp: { html: string } } }[];
      };
      expect(written.widgets.map((w) => w.config.activeApp.html)).toEqual([
        '<p>full</p>',
        '<p>mine</p>',
      ]);
    }
  );

  it('a collaborator mirror with the share’s inline widget in the baseline keeps its html', async () => {
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
    const update = vi.fn();
    const inline = {
      ...slimMiniApp('theirs'),
      config: { activeApp: { id: 'theirs', title: 'A', html: '<p>share</p>' } },
    };
    (firestore.runTransaction as unknown as Fn).mockImplementation(
      (_db: unknown, fn: (t: unknown) => Promise<unknown>) =>
        fn({
          get: () =>
            Promise.resolve({
              exists: () => true,
              data: () => ({ widgets: [inline] }),
            }),
          update,
        })
    );
    const mine: Dashboard = {
      ...board,
      widgets: [slimMiniApp('theirs')],
      linkedShareId: 's1',
      linkedShareRole: 'collaborator',
    };
    await renderHook(() =>
      useFirestore('collab3')
    ).result.current.mirrorSharedBoard('s1', mine, {
      ...sharedBoardBaseline(mine),
      widgets: [inline],
    });
    const patch = update.mock.calls[0][1] as {
      widgets: { config: { activeApp: { html: string } } }[];
    };
    expect(patch.widgets[0].config.activeApp.html).toBe('<p>share</p>');
  });

  it('a collaborator mirror with no baseline reads the share once for a slim app', async () => {
    const inline = {
      ...slimMiniApp('theirs'),
      config: { activeApp: { id: 'theirs', title: 'A', html: '<p>share</p>' } },
    };
    (firestore.getDoc as unknown as Fn).mockImplementation(() =>
      Promise.resolve({
        exists: () => true,
        data: () => ({ widgets: [inline] }),
      })
    );
    await renderHook(() =>
      useFirestore('collab4')
    ).result.current.mirrorSharedBoard('s1', {
      ...board,
      widgets: [slimMiniApp('theirs')],
      linkedShareId: 's1',
      linkedShareRole: 'collaborator',
    });
    const patch = (firestore.updateDoc as unknown as Fn).mock.calls[0][1] as {
      widgets: { config: { activeApp: { html: string } } }[];
    };
    expect(patch.widgets[0].config.activeApp.html).toBe('<p>share</p>');
  });

  it('an owner mirror never refills from the share', async () => {
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
    await renderHook(() =>
      useFirestore('owner1')
    ).result.current.mirrorSharedBoard('s1', {
      ...board,
      widgets: [slimMiniApp('gone')],
      linkedShareId: 's1',
      linkedShareRole: 'owner',
    });
    expect(firestore.getDoc).toHaveBeenCalledTimes(1);
    const patch = (firestore.updateDoc as unknown as Fn).mock.calls[0][1] as {
      widgets: { config: { activeApp: { html: string } } }[];
    };
    expect(patch.widgets[0].config.activeApp.html).toBe('');
  });

  it('an offline collaborator mirror falls back with the baseline’s share html', async () => {
    (firestore.getDoc as unknown as Fn).mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
    (firestore.runTransaction as unknown as Fn).mockRejectedValue({
      code: 'unavailable',
    });
    const inline = {
      ...slimMiniApp('theirs'),
      config: { activeApp: { id: 'theirs', title: 'A', html: '<p>share</p>' } },
    };
    const mine: Dashboard = {
      ...board,
      widgets: [slimMiniApp('theirs')],
      linkedShareId: 's1',
      linkedShareRole: 'collaborator',
    };
    await renderHook(() =>
      useFirestore('collab5')
    ).result.current.mirrorSharedBoard('s1', mine, {
      ...sharedBoardBaseline(mine),
      widgets: [inline],
    });
    const patch = (firestore.updateDoc as unknown as Fn).mock.calls[0][1] as {
      widgets: { config: { activeApp: { html: string } } }[];
    };
    expect(patch.widgets[0].config.activeApp.html).toBe('<p>share</p>');
  });
});
