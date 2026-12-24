/* @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SaveAsTemplateModal } from '@/components/admin/SaveAsTemplateModal';
import { clearMiniAppLibraryCache } from '@/utils/hydrateMiniAppHtml';
import type {
  Collection,
  Dashboard,
  AnyTemplate,
  DashboardTemplate,
} from '@/types';

const addToastMock = vi.hoisted(() => vi.fn());
const addDocMock = vi.fn().mockResolvedValue({ id: 'new-template-id' });
const setDocMock = vi.fn().mockResolvedValue(undefined);
const libraryHtml = vi.hoisted(
  (): { length: number; byId: Record<string, number> } => ({
    length: 1_000_000,
    byId: {},
  })
);

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'COLL_REF'),
  doc: vi.fn((...segments: unknown[]) => segments.at(-1) ?? 'DOC_REF'),
  onSnapshot: vi.fn((_q: unknown, _onNext: unknown) => () => undefined),
  query: vi.fn((c: unknown) => c),
  orderBy: vi.fn(),
  addDoc: (...args: unknown[]): unknown => addDocMock(...args),
  setDoc: (...args: unknown[]): unknown => setDocMock(...args),
  getDoc: (id: string) =>
    Promise.resolve({
      exists: () => true,
      data: () => ({
        html: 'x'.repeat(libraryHtml.byId[id] ?? libraryHtml.length),
      }),
    }),
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: true, // routes writes to mock store, not Firestore
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'admin-uid', email: 'admin@example.com' } }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: addToastMock }),
}));

vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => [],
}));

const savedTemplates: AnyTemplate[] = [];
vi.mock('@/hooks/useTemplateStore', () => ({
  mockTemplateStore: {
    save: (t: AnyTemplate) => {
      savedTemplates.push(t);
    },
    getAll: () => savedTemplates,
  },
}));

const collection: Collection = {
  id: 'coll1',
  name: 'Morning Routine',
  parentCollectionId: null,
  order: 0,
  color: '#abc',
  icon: 'star',
  createdAt: 1000,
};

const board = (id: string, name: string): Dashboard => ({
  id,
  name,
  background: 'bg-slate-900',
  widgets: [],
  createdAt: 1000,
  collectionId: 'coll1',
});

beforeEach(() => {
  addDocMock.mockClear();
  setDocMock.mockClear();
  savedTemplates.length = 0;
  addToastMock.mockClear();
  libraryHtml.length = 1_000_000;
  libraryHtml.byId = {};
  clearMiniAppLibraryCache();
});

describe('SaveAsTemplateModal — Collection target', () => {
  it('captures Collection metadata + child Board snapshots when saving a Collection', async () => {
    render(
      <SaveAsTemplateModal
        isOpen
        onClose={() => undefined}
        target={{
          kind: 'collection',
          collection,
          boards: [board('b1', 'Welcome'), board('b2', 'Math')],
        }}
      />
    );

    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Morning Routine/i), {
      target: { value: 'My Template' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save New Template/i }));

    await waitFor(() => expect(savedTemplates).toHaveLength(1));
    expect(addDocMock).not.toHaveBeenCalled();
    const written = savedTemplates[0] as unknown as Record<string, unknown>;
    expect(written.type).toBe('collection');
    expect(written.collectionSnapshot).toMatchObject({
      name: 'Morning Routine',
      color: '#abc',
      icon: 'star',
    });
    expect(written.boardSnapshots).toHaveLength(2);
    const snapshots = written.boardSnapshots as Array<Record<string, unknown>>;
    expect(snapshots[0]).toMatchObject({ id: 'b1', name: 'Welcome' });
    expect(snapshots[1]).toMatchObject({ id: 'b2', name: 'Math' });
    expect(snapshots[0]).not.toHaveProperty('collectionId');
    expect(snapshots[1]).not.toHaveProperty('collectionId');
    expect(written.name).toBe('My Template');
    expect(written.createdBy).toBe('admin@example.com');
  });

  it('keeps a Collection template under the document limit when its filled boards pass it', async () => {
    libraryHtml.length = 400_000;
    libraryHtml.byId = { 'app-b4': 5_000 };
    const boards = ['b1', 'b2', 'b3', 'b4'].map((id): Dashboard => ({
      ...board(id, id),
      widgets: [
        {
          id: `${id}-w`,
          type: 'miniApp',
          x: 0,
          y: 0,
          w: 400,
          h: 300,
          z: 1,
          flipped: false,
          config: { activeApp: { id: `app-${id}`, title: id, html: '' } },
        },
      ],
    }));
    render(
      <SaveAsTemplateModal
        isOpen
        onClose={() => undefined}
        target={{ kind: 'collection', collection, boards }}
      />
    );
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Morning Routine/i), {
      target: { value: 'Big folder' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save New Template/i }));

    await waitFor(() => expect(savedTemplates).toHaveLength(1));
    expect(JSON.stringify(savedTemplates[0]).length).toBeLessThan(1_048_576);
    const { boardSnapshots } = savedTemplates[0] as unknown as {
      boardSnapshots: { widgets: { config: unknown }[] }[];
    };
    const filled = boardSnapshots.map(
      (snapshot) => JSON.stringify(snapshot.widgets[0].config).length > 5_000
    );
    expect(filled).toEqual([true, true, false, true]);
    expect(addToastMock).toHaveBeenCalledWith(
      'Some Mini Apps are too large to share. They will appear empty for others.',
      'warning',
      undefined,
      expect.objectContaining({ persist: true })
    );
  });

  it('renders the Collection title in the modal heading', () => {
    render(
      <SaveAsTemplateModal
        isOpen
        onClose={() => undefined}
        target={{
          kind: 'collection',
          collection,
          boards: [board('b1', 'Welcome')],
        }}
      />
    );
    expect(screen.getByText(/Save Folder as Template/i)).toBeInTheDocument();
  });
});

describe('SaveAsTemplateModal — Board target', () => {
  const someBoard: Dashboard = {
    id: 'b1',
    name: 'My Board',
    background: 'bg-slate-900',
    widgets: [{ id: 'w1', type: 'clock' } as Dashboard['widgets'][number]],
    createdAt: 1000,
  };

  it('writes a Board-target template with type: "board" and widgets', async () => {
    render(
      <SaveAsTemplateModal
        isOpen
        onClose={() => undefined}
        target={{ kind: 'board', dashboard: someBoard }}
      />
    );

    expect(screen.getByText(/Save Board as Template/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Morning Routine/i), {
      target: { value: 'My Board Template' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save New Template/i }));

    await waitFor(() => expect(savedTemplates).toHaveLength(1));
    const written = savedTemplates[0] as unknown as DashboardTemplate;
    expect(written.type).toBe('board');
    expect(written.name).toBe('My Board Template');
    expect(written.widgets).toHaveLength(1);
    expect(written.createdBy).toBe('admin@example.com');
    expect(addDocMock).not.toHaveBeenCalled();
  });

  it('keeps the Board and Collection Connections, without a Run in progress', async () => {
    const connected: Dashboard = {
      ...someBoard,
      connections: [
        {
          id: 's1',
          kind: 'sequence',
          steps: [{ id: 'st', actions: [{ widgetId: 'w1', action: 'x' }] }],
          repeat: 'once',
          run: { deviceId: 'd', stepIndex: 0, stepStartedAt: 1, loops: 0 },
        },
      ],
    };
    const { unmount } = render(
      <SaveAsTemplateModal
        isOpen
        onClose={() => undefined}
        target={{ kind: 'board', dashboard: connected }}
      />
    );
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Morning Routine/i), {
      target: { value: 'Connected' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save New Template/i }));
    await waitFor(() => expect(savedTemplates).toHaveLength(1));
    const boardTpl = savedTemplates[0] as unknown as DashboardTemplate;
    expect(boardTpl.connections).toEqual([
      expect.objectContaining({ id: 's1', run: null }),
    ]);
    unmount();

    render(
      <SaveAsTemplateModal
        isOpen
        onClose={() => undefined}
        target={{ kind: 'collection', collection, boards: [connected] }}
      />
    );
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Morning Routine/i), {
      target: { value: 'Connected set' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save New Template/i }));
    await waitFor(() => expect(savedTemplates).toHaveLength(2));
    const collTpl = savedTemplates[1] as unknown as {
      boardSnapshots: Dashboard[];
    };
    expect(collTpl.boardSnapshots[0].connections).toEqual([
      expect.objectContaining({ id: 's1', run: null }),
    ]);
  });

  it('warns when a Mini App is too large for the template', async () => {
    const slim: Dashboard = {
      ...board('big', 'Big'),
      widgets: [
        {
          id: 'w1',
          type: 'miniApp',
          x: 0,
          y: 0,
          w: 400,
          h: 300,
          z: 1,
          flipped: false,
          config: { activeApp: { id: 'huge', title: 'Huge', html: '' } },
        },
      ],
    };
    render(
      <SaveAsTemplateModal
        isOpen
        onClose={() => undefined}
        target={{ kind: 'board', dashboard: slim }}
      />
    );
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Morning Routine/i), {
      target: { value: 'Big' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save New Template/i }));

    await waitFor(() => expect(savedTemplates).toHaveLength(1));
    expect(addToastMock).toHaveBeenCalledWith(
      'Some Mini Apps are too large to share. They will appear empty for others.',
      'warning',
      undefined,
      expect.objectContaining({ persist: true })
    );
  });
});
