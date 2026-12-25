import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FlashcardsWidget } from './Widget';
import { stashPastedFlashcards } from './utils/pastedDrafts';
import { useFlashcardSets } from '@/hooks/useFlashcardSets';
import { useFlashcardAssignments } from '@/hooks/useFlashcardAssignments';
import { useFolders } from '@/hooks/useFolders';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { noSubShareKey } from '@/tests/testHelpers/subShareContent';
import type { FlashcardSet, WidgetData } from '@/types';
import { subShareContextValue } from '@/tests/helpers/subShareContext';

vi.mock('@/hooks/useClaudeReview', () => ({
  useClaudeReview: () => ({
    needsReview: () => false,
    badge: () => null,
    confirmUse: () => Promise.resolve(true),
    markReviewed: () => undefined,
    whenReviewed: (_item: unknown, go: () => void) => go(),
  }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1' },
    ensureGoogleScope: vi.fn(),
    canAccessFeature: () => false,
  }),
}));
vi.mock('@/hooks/usePlcs', () => ({ usePlcs: () => ({ plcs: [] }) }));
const dashboardMock = vi.hoisted(() => ({
  addToast: vi.fn(),
  updateWidget: vi.fn(),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ ...dashboardMock, rosters: [] }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/hooks/useGooglePicker', () => ({
  useGooglePicker: () => ({ openPicker: vi.fn() }),
}));
vi.mock('@/hooks/useFlashcardSets', () => ({
  useFlashcardSets: vi.fn(),
  FlashcardStudySyncError: class extends Error {},
}));
vi.mock('@/hooks/useFlashcardAssignments', () => ({
  useFlashcardAssignments: vi.fn(),
}));
vi.mock('@/hooks/useFolders', () => ({ useFolders: vi.fn() }));
vi.mock('@/hooks/useTeacherBellPeriods', () => ({
  useAssignPeriodAccess: () => undefined,
}));
vi.mock('@/config/firebase', () => ({
  db: {},
  functions: {},
  isAuthBypass: false,
}));
vi.mock('firebase/functions', () => ({ httpsCallable: () => vi.fn() }));
vi.mock('@/components/widgets/WidgetLayout', () => ({
  WidgetLayout: ({ content }: { content: React.ReactNode }) => (
    <div>{content}</div>
  ),
}));

vi.mock('@/components/subs/SubLaunchPanel', () => ({
  SubLaunchPanel: ({ kind, itemId }: { kind: string; itemId: string }) => (
    <div data-testid="sub-launch" data-kind={kind} data-item={itemId} />
  ),
}));

vi.mock('@/components/flashcards/FlashcardPlayer', () => ({
  FlashcardPlayer: ({
    cards,
    onBack,
    onSettingsChange,
  }: {
    cards: { term: string }[];
    onBack?: () => void;
    onSettingsChange?: () => void;
  }) => (
    <div data-testid="player">
      <span>{`${cards.length} cards: ${cards.map((c) => c.term).join(', ')}`}</span>
      {onBack ? <button>Back to library</button> : null}
      {onSettingsChange ? <span>settings writable</span> : null}
    </div>
  ),
}));

const ownSet: FlashcardSet = {
  id: 's-1',
  title: 'Cell biology',
  termLanguage: 'en',
  definitionLanguage: 'en',
  cards: [
    { id: 'c1', term: 'Mitochondria', definition: 'Powerhouse' },
    { id: 'c2', term: 'Ribosome', definition: 'Builds proteins' },
  ],
  createdAt: 1,
  updatedAt: 2,
};

const widget = (presentSetId: string | null): WidgetData =>
  ({
    id: 'widget-1',
    type: 'flashcards',
    config: { presentSetId, view: presentSetId ? 'present' : 'library' },
  }) as unknown as WidgetData;

function mockHooks() {
  vi.clearAllMocks();
  vi.mocked(useFlashcardSets).mockReturnValue({
    sets: [ownSet],
    loading: false,
    error: null,
    saveSet: vi.fn(),
    deleteSet: vi.fn(),
    publishSet: vi.fn(),
    revokeShare: vi.fn(),
    fillSpeakVoices: vi.fn(),
  });
  vi.mocked(useFlashcardAssignments).mockReturnValue({
    assignments: [],
    loading: false,
    error: null,
  } as unknown as ReturnType<typeof useFlashcardAssignments>);
  vi.mocked(useFolders).mockReturnValue({
    folders: [],
  } as unknown as ReturnType<typeof useFolders>);
}

const boardItemMock = vi.hoisted(() => {
  const state: {
    status: 'off' | 'pending' | 'foreign' | 'none';
    item: { ownerUid: string; payload: unknown } | null;
  } = { status: 'off', item: null };
  return {
    shareId: null as string | null,
    state,
    published: [] as {
      itemId?: string | null;
      version?: string | null;
      build?: () => Promise<unknown>;
    }[],
  };
});
vi.mock('@/hooks/useSharedBoardItem', () => ({
  useSharedBoardItem: () => boardItemMock.state,
  useSharedBoardItemPublisher: (args: {
    itemId?: string | null;
    version?: string | null;
    build?: () => Promise<unknown>;
  }) => {
    boardItemMock.published.push(args);
  },
}));

beforeEach(() => {
  boardItemMock.shareId = null;
  boardItemMock.state = { status: 'off', item: null };
  boardItemMock.published = [];
});
describe('FlashcardsWidget — inside a sub share', () => {
  beforeEach(mockHooks);

  function InShare({
    payload,
    children,
  }: {
    payload: unknown;
    children: React.ReactNode;
  }) {
    return (
      <SubShareContentContext.Provider
        value={subShareContextValue({
          shareId: 'share-1',
          version: 0,
          loadKey: noSubShareKey,
          load: () => Promise.resolve(payload),
        })}
      >
        {children}
      </SubShareContentContext.Provider>
    );
  }

  const bundled = {
    set: {
      id: 's-1',
      title: 'Cell biology',
      termLanguage: 'en',
      definitionLanguage: 'en',
      cards: [{ id: 'c1', term: 'Bundled term', definition: 'Bundled' }],
    },
  };

  it('presents the bundled set, not one from the viewer’s library', async () => {
    render(
      <InShare payload={bundled}>
        <FlashcardsWidget widget={widget('s-1')} />
      </InShare>
    );

    expect(
      await screen.findByText('1 cards: Bundled term')
    ).toBeInTheDocument();
  });

  it('opens no listener against the substitute’s own account', async () => {
    render(
      <InShare payload={bundled}>
        <FlashcardsWidget widget={widget('s-1')} />
      </InShare>
    );

    await screen.findByTestId('player');
    expect(vi.mocked(useFlashcardSets)).toHaveBeenCalledWith(undefined);
    expect(vi.mocked(useFlashcardAssignments)).toHaveBeenCalledWith(undefined);
    expect(vi.mocked(useFolders)).toHaveBeenCalledWith(undefined, 'flashcards');
  });

  it('offers no way back to a library and no settings to save', async () => {
    render(
      <InShare payload={bundled}>
        <FlashcardsWidget widget={widget('s-1')} />
      </InShare>
    );

    await screen.findByTestId('player');
    expect(screen.queryByText('Back to library')).not.toBeInTheDocument();
    expect(screen.queryByText('settings writable')).not.toBeInTheDocument();
  });

  it('presents the set even when the teacher left the widget on the library', async () => {
    const onLibrary = {
      ...widget('s-1'),
      config: { presentSetId: 's-1', view: 'library' },
    } as unknown as WidgetData;

    render(
      <InShare payload={bundled}>
        <FlashcardsWidget widget={onLibrary} />
      </InShare>
    );

    expect(await screen.findByTestId('player')).toBeInTheDocument();
  });

  it('says so when the widget had no set open', async () => {
    render(
      <InShare payload={null}>
        <FlashcardsWidget widget={widget(null)} />
      </InShare>
    );

    expect(await screen.findByText('No flashcards')).toBeInTheDocument();
    expect(screen.queryByTestId('player')).not.toBeInTheDocument();
  });
});

describe('FlashcardsWidget — starting a shared set', () => {
  beforeEach(mockHooks);

  function InShare({
    payload,
    children,
  }: {
    payload: unknown;
    children: React.ReactNode;
  }) {
    return (
      <SubShareContentContext.Provider
        value={subShareContextValue({
          shareId: 'share-1',
          version: 0,
          loadKey: noSubShareKey,
          load: () => Promise.resolve(payload),
        })}
      >
        {children}
      </SubShareContentContext.Provider>
    );
  }

  const bundled = {
    set: {
      id: 's-1',
      title: 'Cell biology',
      termLanguage: 'en',
      definitionLanguage: 'en',
      cards: [{ id: 'c1', term: 'Bundled term', definition: 'Bundled' }],
    },
  };

  it('offers to start the set the sub is presenting', async () => {
    render(
      <InShare payload={bundled}>
        <FlashcardsWidget widget={widget('s-1')} />
      </InShare>
    );

    const panel = await screen.findByTestId('sub-launch');
    expect(panel).toHaveAttribute('data-kind', 'flashcards');
    expect(panel).toHaveAttribute('data-item', 's-1');
  });

  it('offers nothing on the teacher\u2019s own board', () => {
    render(<FlashcardsWidget widget={widget('s-1')} />);

    expect(screen.queryByTestId('sub-launch')).not.toBeInTheDocument();
  });
});

describe('FlashcardsWidget — on the teacher’s own board', () => {
  beforeEach(mockHooks);

  it('presents their own set, with the library and settings available', () => {
    render(<FlashcardsWidget widget={widget('s-1')} />);

    expect(
      screen.getByText('2 cards: Mitochondria, Ribosome')
    ).toBeInTheDocument();
    expect(screen.getByText('Back to library')).toBeInTheDocument();
    expect(screen.getByText('settings writable')).toBeInTheDocument();
    expect(vi.mocked(useFlashcardSets)).toHaveBeenCalledWith('teacher-1');
  });

  it('refuses to present a set with a card missing its term', () => {
    vi.mocked(useFlashcardSets).mockReturnValue({
      ...vi.mocked(useFlashcardSets)('teacher-1'),
      sets: [
        {
          ...ownSet,
          cards: [{ id: 'c1', term: '', definition: 'Powerhouse' }],
        },
      ],
    });
    render(<FlashcardsWidget widget={widget(null)} />);

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Present' }));

    expect(dashboardMock.addToast).toHaveBeenCalledWith(
      'Not ready to use yet: Card 1: term is required',
      'error'
    );
    expect(dashboardMock.updateWidget).not.toHaveBeenCalled();
  });

  it('refuses a public link for a set without a title', async () => {
    const sets = vi.mocked(useFlashcardSets)('teacher-1');
    vi.mocked(useFlashcardSets).mockReturnValue({
      ...sets,
      sets: [{ ...ownSet, title: ' ' }],
    });
    render(<FlashcardsWidget widget={widget(null)} />);

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Share' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Get link' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create public link' }));

    await waitFor(() =>
      expect(dashboardMock.addToast).toHaveBeenCalledWith(
        'Not ready to use yet: Set title is required',
        'error'
      )
    );
    expect(sets.publishSet).not.toHaveBeenCalled();
  });
});

describe('FlashcardsWidget — on a Synced or View-Only board', () => {
  beforeEach(mockHooks);

  const hostSet = {
    id: 'host-set',
    title: 'Planets',
    termLanguage: 'en',
    definitionLanguage: 'en',
    cards: [{ id: 'h1', term: 'Mars', definition: 'Red planet' }],
  };

  it("presents another member's set read-only", () => {
    boardItemMock.state = {
      status: 'foreign',
      item: { ownerUid: 'host-1', payload: { set: hostSet } },
    };
    render(<FlashcardsWidget widget={widget('host-set')} />);

    expect(screen.getByText('1 cards: Mars')).toBeInTheDocument();
    expect(screen.queryByText('Back to library')).not.toBeInTheDocument();
    expect(screen.queryByText('settings writable')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sub-launch')).not.toBeInTheDocument();
  });

  it("waits for the board's copy instead of showing the viewer's library", () => {
    boardItemMock.state = { status: 'pending', item: null };
    render(<FlashcardsWidget widget={widget('host-set')} />);

    expect(screen.getByText('Opening…')).toBeInTheDocument();
  });

  it('publishes the set the owner is presenting', () => {
    render(<FlashcardsWidget widget={widget('s-1')} />);
    expect(boardItemMock.published.at(-1)).toMatchObject({
      itemId: 's-1',
      version: expect.any(String) as unknown,
    });
  });
});

describe('FlashcardsWidget — pasted onto the board', () => {
  beforeEach(mockHooks);

  it('opens the editor on a new set holding the pasted cards', () => {
    const pasteDraftId = stashPastedFlashcards([
      { id: 'p1', term: 'hola', definition: 'hello' },
      { id: 'p2', term: 'adiós', definition: 'goodbye' },
    ]);
    render(
      <FlashcardsWidget
        widget={
          {
            id: 'widget-2',
            type: 'flashcards',
            config: { view: 'library', pasteDraftId },
          } as unknown as WidgetData
        }
      />
    );

    expect(screen.getByDisplayValue('hola')).toBeInTheDocument();
    expect(screen.getByDisplayValue('goodbye')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
