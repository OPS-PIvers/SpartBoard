import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type {
  Dashboard,
  DrawableObject,
  DrawingConfig,
  WidgetData,
} from '@/types';

interface Actor {
  uid: string;
  board: Partial<Dashboard>;
  sharedCanvas: boolean;
  isAdmin?: boolean | null;
  flagsLoading?: boolean;
}

const { ActorContext } = await vi.hoisted(async () => {
  const { createContext } = await import('react');
  return { ActorContext: createContext<Actor | null>(null) };
});

const { store, listeners, emit } = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  const listeners = new Map<string, Set<(snap: unknown) => void>>();
  const emit = (col: string) => {
    const docs = [...store]
      .filter(([path]) => path.slice(0, path.lastIndexOf('/')) === col)
      .map(([path, data]) => ({
        id: path.slice(path.lastIndexOf('/') + 1),
        data: () => data,
      }));
    listeners.get(col)?.forEach((cb) => cb({ docs }));
  };
  return { store, listeners, emit };
});

vi.mock('firebase/firestore', () => {
  const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/'));
  const setDoc = (path: string, data: Record<string, unknown>) => {
    store.set(path, data);
    emit(parentOf(path));
    return Promise.resolve();
  };
  const deleteDoc = (path: string) => {
    store.delete(path);
    emit(parentOf(path));
    return Promise.resolve();
  };
  return {
    collection: (_db: unknown, ...segments: string[]) => segments.join('/'),
    doc: (_db: unknown, ...segments: string[]) => segments.join('/'),
    setDoc,
    deleteDoc,
    getDocs: () => Promise.resolve({ docs: [] }),
    onSnapshot: (col: string, cb: (snap: unknown) => void) => {
      const set = listeners.get(col) ?? new Set();
      set.add(cb);
      listeners.set(col, set);
      return () => set.delete(cb);
    },
    writeBatch: () => {
      const paths: string[] = [];
      return {
        delete: (path: string) => paths.push(path),
        commit: () => {
          for (const path of paths) void deleteDoc(path);
          return Promise.resolve();
        },
      };
    },
  };
});
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/context/useAuth', async () => {
  const { useContext } = await import('react');
  return {
    useAuth: () => {
      const actor = useContext(ActorContext);
      return {
        user: { uid: actor?.uid },
        isAdmin: actor?.isAdmin ?? (actor?.isAdmin === null ? null : false),
        globalPermissionsLoaded: !actor?.flagsLoading,
        canAccessFeature: (id: string) =>
          id === 'drawing-shared-canvas' ? actor?.sharedCanvas : true,
      };
    },
  };
});
const updateWidget = vi.fn();
vi.mock('@/context/useDashboard', async () => {
  const { useContext } = await import('react');
  return {
    useDashboard: () => ({
      updateWidget,
      activeDashboard: useContext(ActorContext)?.board,
      addToast: vi.fn(),
      addWidget: vi.fn(),
      drawingWidgetsMigrating: new Set<string>(),
    }),
  };
});
vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => ({ uploadFile: vi.fn() }),
}));

import { DrawingWidget } from '@/components/widgets/DrawingWidget/Widget';
import { __resetForTests } from '@/components/widgets/DrawingWidget/useDrawingObjectsDoc';

const HOST_OBJECTS =
  'users/host/dashboards/host-board/drawings/w1/pages/p1/objects';

const synced = (role: Dashboard['linkedShareRole']): Partial<Dashboard> => ({
  id: 'member-board',
  widgets: [],
  linkedShareId: 'share',
  linkedShareRole: role,
  linkedShareHostUid: 'host',
  linkedShareHostDashboardId: 'host-board',
});

const HOST: Actor = {
  uid: 'host',
  board: { id: 'host-board', widgets: [], linkedShareRole: 'owner' },
  sharedCanvas: true,
};
const MEMBER: Actor = {
  uid: 'member',
  board: synced('collaborator'),
  sharedCanvas: true,
};

const widgetWith = (config: Partial<DrawingConfig> = {}): WidgetData => ({
  id: 'w1',
  type: 'drawing',
  x: 0,
  y: 0,
  w: 400,
  h: 300,
  z: 1,
  flipped: false,
  config: {
    subcollectionMigrated: true,
    currentPage: 0,
    pages: [{ id: 'p1', objects: [], background: 'blank' }],
    ...config,
  },
});

const open = (actor: Actor, config?: Partial<DrawingConfig>) => {
  let become: (next: Actor) => void = () => undefined;
  const Harness = () => {
    const [value, setValue] = useState(actor);
    useEffect(() => {
      become = setValue;
    }, []);
    return (
      <ActorContext.Provider value={value}>
        <DrawingWidget widget={widgetWith(config)} />
      </ActorContext.Provider>
    );
  };
  const { container } = render(<Harness />);
  act(() => [...listeners.keys()].forEach(emit));
  const canvas = container.querySelector('canvas');
  if (!canvas) throw new Error('Canvas not found');
  const drag = (from: [number, number], to: [number, number]) => {
    for (const [type, [clientX, clientY]] of [
      ['pointerdown', from],
      ['pointermove', to],
      ['pointerup', to],
    ] as const) {
      fireEvent(
        canvas,
        new PointerEvent(type, { bubbles: true, clientX, clientY })
      );
    }
  };
  const button = (name: string) =>
    within(container).getByLabelText<HTMLButtonElement>(name);
  return {
    canvas,
    become: (next: Actor) => {
      act(() => become(next));
      act(() => [...listeners.keys()].forEach(emit));
    },
    wrapper: canvas.parentElement as HTMLElement,
    drag,
    draw: () => drag([10, 10], [60, 60]),
    button,
    click: (name: string) => act(() => button(name).click()),
  };
};

const stroke = (id: string, authorUid?: string, at = 20): DrawableObject => ({
  id,
  kind: 'rect',
  z: 0,
  x: at,
  y: at,
  w: 40,
  h: 40,
  stroke: '#000000',
  strokeWidth: 4,
  fill: '#000000',
  ...(authorUid ? { authorUid } : {}),
});

const seed = (...objects: DrawableObject[]) =>
  objects.forEach((o) => store.set(`${HOST_OBJECTS}/${o.id}`, { ...o }));

const onCanvas = () =>
  [...store.values()].map((o) => (o.authorUid as string) ?? 'host');
const ids = () => [...store.values()].map((o) => o.id as string).sort();

beforeEach(() => {
  store.clear();
  listeners.clear();
  updateWidget.mockClear();
  const context = new Proxy(
    {},
    {
      get: (_t, key) =>
        key === 'canvas' ? { width: 400, height: 212 } : () => undefined,
      set: () => true,
    }
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as CanvasRenderingContext2D
  );
  vi.spyOn(
    HTMLCanvasElement.prototype,
    'getBoundingClientRect'
  ).mockReturnValue(new DOMRect(0, 0, 400, 212));
});

afterEach(() => {
  cleanup();
  __resetForTests();
  vi.restoreAllMocks();
});

describe('drawing on a Synced board', () => {
  it("puts a collaborator's strokes on the host's canvas with their author", () => {
    const host = open(HOST);
    const member = open(MEMBER);
    expect(host.button('Clear All').disabled).toBe(true);
    member.draw();
    host.draw();
    expect([...store.keys()].every((p) => p.startsWith(HOST_OBJECTS))).toBe(
      true
    );
    expect(onCanvas()).toEqual(['member', 'host']);
    expect(host.button('Clear All').disabled).toBe(false);
  });

  it("a collaborator's Undo keeps what the host drew meanwhile", () => {
    const host = open(HOST);
    const member = open(MEMBER);
    member.draw();
    host.draw();
    member.click('Undo');
    expect(onCanvas()).toEqual(['host']);
    member.click('Redo');
    expect(onCanvas().sort()).toEqual(['host', 'member']);
  });

  it("a collaborator's Clear All removes only their own strokes", () => {
    seed(stroke('host-old'), stroke('other', 'someone-else'));
    const host = open(HOST);
    const member = open(MEMBER);
    member.draw();
    host.draw();
    member.draw();
    member.click('Clear All');
    expect(onCanvas().sort()).toEqual(['host', 'host', 'someone-else']);
    expect(member.button('Clear All').disabled).toBe(true);
    host.draw();
    member.click('Undo');
    expect(onCanvas().sort()).toEqual([
      'host',
      'host',
      'host',
      'member',
      'member',
      'someone-else',
    ]);
  });

  it("the host's Clear All removes everything, and its Undo keeps later strokes", () => {
    seed(stroke('host-old'), stroke('theirs', 'member'));
    const host = open(HOST);
    const member = open(MEMBER);
    host.click('Clear All');
    expect(store.size).toBe(0);
    member.draw();
    host.click('Undo');
    expect(onCanvas().sort()).toEqual(['host', 'member', 'member']);
    expect(store.get(`${HOST_OBJECTS}/theirs`)?.authorUid).toBe('member');
    expect(store.get(`${HOST_OBJECTS}/host-old`)).not.toHaveProperty(
      'authorUid'
    );
  });

  it("a collaborator's Undo after the host clears adds nothing back", () => {
    const host = open(HOST);
    const member = open(MEMBER);
    member.draw();
    host.click('Clear All');
    member.click('Undo');
    expect(store.size).toBe(0);
  });

  it('a collaborator selects and erases only their own objects', () => {
    seed(stroke('host-old'), stroke('mine', 'member', 120));
    const eraser = open(MEMBER, { activeTool: 'eraser', eraserMode: 'object' });
    eraser.drag([40, 40], [140, 140]);
    expect(ids()).toEqual(['host-old']);
    cleanup();
    const select = open(MEMBER, { activeTool: 'select' });
    select.drag([40, 40], [90, 90]);
    fireEvent.keyDown(select.wrapper, { key: 'Delete' });
    expect(store.get(`${HOST_OBJECTS}/host-old`)).toMatchObject({ x: 20 });
    seed(stroke('mine', 'member', 120));
    cleanup();
    __resetForTests();
    const again = open(MEMBER, { activeTool: 'select' });
    again.drag([140, 140], [170, 140]);
    expect(store.get(`${HOST_OBJECTS}/mine`)).toMatchObject({
      x: 150,
      authorUid: 'member',
    });
    fireEvent.keyDown(again.wrapper, { key: 'Delete' });
    expect(ids()).toEqual(['host-old']);
  });

  it("a collaborator's default eraser removes their own objects and paints over nothing", () => {
    seed(stroke('host-old'), stroke('mine', 'member', 120));
    const member = open(MEMBER, { activeTool: 'eraser' });
    member.drag([40, 40], [45, 45]);
    expect(ids()).toEqual(['host-old', 'mine']);
    member.drag([40, 40], [140, 140]);
    expect(ids()).toEqual(['host-old']);
    member.click('Eraser');
    expect(screen.queryByLabelText('Stroke eraser')).toBeNull();
    expect(screen.queryByLabelText('Stroke width')).toBeNull();
    expect(
      screen.getByLabelText('Object eraser').getAttribute('aria-pressed')
    ).toBe('true');
  });

  it.each([
    ['the host', HOST, true],
    ['a collaborator on the shared canvas', MEMBER, false],
    [
      'a collaborator on their own copy',
      { ...MEMBER, sharedCanvas: false },
      true,
    ],
  ])('page delete for %s', (_who, actor, offered) => {
    const pane = open(actor, {
      pages: [
        { id: 'p1', objects: [], background: 'blank' },
        { id: 'p2', objects: [], background: 'blank' },
      ],
    });
    pane.click('Manage pages');
    expect(screen.queryByLabelText('Rename page 2')).not.toBeNull();
    expect(screen.queryByLabelText('Page 2 actions') !== null).toBe(offered);
  });

  it('the host and a collaborator on their own copy keep the stroke eraser', () => {
    for (const actor of [HOST, { ...MEMBER, sharedCanvas: false }]) {
      store.clear();
      const pane = open(actor, { activeTool: 'eraser' });
      pane.drag([40, 40], [90, 90]);
      expect([...store.values()].map((o) => o.color)).toEqual(['eraser']);
      pane.click('Eraser');
      expect(screen.queryByLabelText('Stroke eraser')).not.toBeNull();
      expect(screen.queryByLabelText('Stroke width')).not.toBeNull();
      cleanup();
      __resetForTests();
    }
  });

  it("the host's copy of a collaborator's object belongs to the host", () => {
    seed(stroke('theirs', 'member'));
    const host = open(HOST, { activeTool: 'select' });
    host.drag([40, 40], [40, 40]);
    host.click('Duplicate');
    expect(onCanvas().sort()).toEqual(['host', 'member']);
  });

  it.each([
    ['has not been read yet', {}, true],
    ['was hosted before hosts were stored', { linkedShareHostUid: '' }, true],
    ['has none', { linkedShareHostDashboardId: null }, false],
  ])(
    'a collaborator whose host board %s',
    (_what, known: Partial<Dashboard>, blocked) => {
      const { linkedShareHostDashboardId: _id, ...unread } =
        synced('collaborator');
      const member = open({ ...MEMBER, board: { ...unread, ...known } });
      member.draw();
      expect(screen.queryByTestId('drawing-waiting-for-host') !== null).toBe(
        blocked
      );
      expect(screen.queryByText('Start drawing')).toBeNull();
      expect(member.button('Insert image').disabled).toBe(blocked);
      expect(listeners.size).toBe(blocked ? 0 : 1);
      const own = [...store.keys()].filter((path) =>
        path.startsWith('users/member/dashboards/member-board/')
      );
      expect(own).toHaveLength(blocked ? 0 : 1);
      if (!blocked) return;
      member.become(MEMBER);
      expect(screen.queryByTestId('drawing-waiting-for-host')).toBeNull();
      expect(member.button('Undo').disabled).toBe(true);
      member.draw();
      expect(onCanvas()).toEqual(['member']);
      expect([...store.keys()][0].startsWith(HOST_OBJECTS)).toBe(true);
    }
  );

  it.each([
    ['their role', { isAdmin: null }],
    ['the features', { flagsLoading: true }],
  ])('a collaborator waits to draw while %s loads', (_what, loading) => {
    const member = open({ ...MEMBER, sharedCanvas: false, ...loading });
    member.draw();
    expect(store.size).toBe(0);
    member.become(MEMBER);
    member.draw();
    expect([...store.keys()].map((p) => p.startsWith(HOST_OBJECTS))).toEqual([
      true,
    ]);
  });

  it('Undo after moving to the host canvas leaves private strokes where they are', () => {
    const member = open({ ...MEMBER, sharedCanvas: false });
    member.draw();
    member.click('Clear All');
    member.become(MEMBER);
    expect(member.button('Undo').disabled).toBe(true);
    member.click('Undo');
    expect([...store.keys()].filter((p) => p.startsWith(HOST_OBJECTS))).toEqual(
      []
    );
  });

  it('a crafted object neither breaks the host canvas nor sticks to it', () => {
    store.set(`${HOST_OBJECTS}/broken`, { kind: 'path', authorUid: 'member' });
    store.set(`${HOST_OBJECTS}/renamed`, {
      ...stroke('elsewhere', 'member'),
    });
    const host = open(HOST);
    expect(host.button('Clear All').disabled).toBe(false);
    host.click('Clear All');
    expect(store.has(`${HOST_OBJECTS}/renamed`)).toBe(false);
  });

  it('a viewer never writes', () => {
    seed(stroke('host-old'));
    const viewer = open({ ...MEMBER, board: synced('viewer') });
    viewer.draw();
    viewer.click('Clear All');
    expect(ids()).toEqual(['host-old']);
  });

  it('a collaborator without the feature keeps drawing on their own copy', () => {
    seed(stroke('host-old'));
    const member = open({ ...MEMBER, sharedCanvas: false });
    member.draw();
    const own = [...store].filter(([path]) =>
      path.startsWith('users/member/dashboards/member-board/')
    );
    expect(own).toHaveLength(1);
    expect(own[0][1]).not.toHaveProperty('authorUid');
    member.click('Clear All');
    expect(ids()).toEqual(['host-old']);
  });

  it('stores the author on a board whose drawing is still in the widget', () => {
    const member = open(MEMBER, {
      subcollectionMigrated: undefined,
      pages: [{ id: 'p1', objects: [stroke('host-old')], background: 'blank' }],
    });
    member.draw();
    const [, patch] = updateWidget.mock.calls[0] as [
      string,
      { config: DrawingConfig },
    ];
    expect(patch.config.pages?.[0].objects.map((o) => o.authorUid)).toEqual([
      undefined,
      'member',
    ]);
  });
});
