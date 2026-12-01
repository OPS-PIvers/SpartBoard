import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type {
  Plc,
  PlcActionItem,
  PlcDoc,
  PlcNote,
  PlcNoteBlock,
} from '@/types';
import { NotesBody } from '@/components/plc/bodies/NotesBody';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn(() => Promise.resolve(true)) }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'me' },
    canAccessFeature: () => false,
  }),
}));

const recorderStart = vi.fn(() => Promise.resolve());
vi.mock('@/hooks/useMeetingRecorder', () => ({
  useMeetingRecorder: () => ({
    isSupported: true,
    phase: 'idle',
    recordingId: null,
    elapsedMs: 0,
    lengthWarning: false,
    micFallback: false,
    pendingUploads: 0,
    error: null,
    mics: [],
    selectedMicId: null,
    start: recorderStart,
    pause: vi.fn(),
    resume: vi.fn(),
    stop: vi.fn(),
    retryFinalize: vi.fn(),
    selectMic: vi.fn(),
    refreshMics: vi.fn(),
    dismissMicFallback: vi.fn(),
  }),
}));

let docs: PlcDoc[] = [];
vi.mock('@/hooks/usePlcDocs', () => ({
  usePlcDocs: () => ({
    docs,
    loading: false,
    error: null,
    createDoc: vi.fn(() => Promise.resolve('d-new')),
    updateDoc: vi.fn(),
    deleteDoc: vi.fn(),
    restoreDoc: vi.fn(),
  }),
}));

const getOrCreateDocUrlMock = vi.fn(() =>
  Promise.resolve('https://docs.google.com/document/d/made/edit')
);
vi.mock('@/hooks/usePlcNoteGoogleDoc', () => ({
  usePlcNoteGoogleDoc: () => ({
    creatingNoteId: null,
    getOrCreateDocUrl: getOrCreateDocUrlMock,
  }),
}));

vi.mock('@/hooks/usePlcRecordings', () => ({
  usePlcRecordings: () => ({
    recordings: [],
    loading: false,
    deleteAudio: vi.fn(),
  }),
}));

const liveHooks = vi.hoisted(() => ({
  assessments: vi.fn((_id: string | null) => ({
    assessments: [{ id: 'a1', title: 'Unit 3 CFA' }],
  })),
  aggregates: vi.fn((_id: string | null) => ({ aggregates: [] })),
}));
vi.mock('@/hooks/usePlcAssessments', () => ({
  usePlcAssessments: liveHooks.assessments,
}));
vi.mock('@/hooks/usePlcAggregate', () => ({
  usePlcAggregate: liveHooks.aggregates,
}));
vi.mock('@/hooks/useLearningTargets', () => ({
  usePlcLearningTargets: () => ({ list: null }),
}));

vi.mock('@/context/usePlcContext', () => ({
  useCanEditPlcContent: () => true,
}));

vi.mock('@/hooks/usePlcTrash', () => ({
  usePlcSoftDelete: () => ({ softDelete: vi.fn() }),
}));

vi.mock('@/components/plc/notes/NoteActionItems', () => ({
  NoteActionItems: ({
    items,
    onChange,
  }: {
    items: PlcActionItem[];
    onChange: (next: PlcActionItem[]) => void;
  }) => (
    <button
      type="button"
      data-testid="action-items"
      data-count={items.length}
      onClick={() =>
        onChange([
          ...items,
          {
            id: 'new',
            text: 'added',
            done: false,
            createdBy: 'me',
            createdAt: 0,
          },
        ])
      }
    />
  ),
}));

let notes: PlcNote[] = [];
const updateNoteMock = vi.fn(() => Promise.resolve());

vi.mock('@/hooks/usePlcNotes', () => ({
  PlcNoteVersionConflictError: class extends Error {},
  usePlcNotes: () => ({
    notes,
    loading: false,
    error: null,
    createNote: vi.fn(() => Promise.resolve('new')),
    updateNote: updateNoteMock,
    deleteNote: vi.fn(),
    restoreNote: vi.fn(),
  }),
}));

// The CRDT session is stubbed so this suite runs without Firestore.
let crdtStatus: 'idle' | 'loading' | 'ready' | 'error' = 'ready';
let crdtContent = { title: '', body: '', actionItems: [] as PlcActionItem[] };
const setTitleMock = vi.fn();
const setBodyMock = vi.fn();
const setActionItemsMock = vi.fn();

vi.mock('@/hooks/usePlcNoteCrdt', () => ({
  usePlcNoteCrdt: () => ({
    status: crdtStatus,
    doc: null,
    content: crdtContent,
    setTitle: setTitleMock,
    setBody: setBodyMock,
    setActionItems: setActionItemsMock,
  }),
}));

const plc = { id: 'plc1', name: 'Test PLC', members: {} } as Plc;

function noteAt(
  body: string,
  lastEditedAt: number,
  version: number,
  id = 'n1',
  title = 'Shared note'
): PlcNote {
  return {
    id,
    title,
    body,
    createdBy: 'them',
    createdAt: 0,
    lastEditedBy: 'them',
    lastEditedAt,
    version,
    actionItems: [],
  };
}

const bodyBox = () => screen.getByRole('textbox', { name: 'Note' });
const bodyText = () => bodyBox().textContent;
const typeBody = (text: string) => {
  const box = bodyBox();
  box.textContent = text;
  fireEvent.input(box);
};

beforeEach(() => {
  vi.useFakeTimers();
  updateNoteMock.mockClear();
  setTitleMock.mockClear();
  setBodyMock.mockClear();
  setActionItemsMock.mockClear();
  docs = [];
  getOrCreateDocUrlMock.mockClear();
  recorderStart.mockClear();
  crdtStatus = 'ready';
  crdtContent = { title: 'Shared note', body: 'Hello', actionItems: [] };
  notes = [noteAt('Hello', 1000, 1)];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('NotesBody collaborative editor', () => {
  beforeEach(() => {
    crdtContent = { title: 'Shared note', body: 'Hello', actionItems: [] };
  });

  it('routes typing into the CRDT instead of a debounced save', () => {
    render(<NotesBody plc={plc} />);

    typeBody('Hello world');
    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(setBodyMock).toHaveBeenCalledWith('Hello world');
    // The version-preconditioned write is what produced the conflict popup.
    expect(updateNoteMock).not.toHaveBeenCalled();
  });

  it('renders the merged text coming back from the CRDT', () => {
    const { rerender } = render(<NotesBody plc={plc} />);
    expect(bodyText()).toBe('Hello');

    crdtContent = {
      title: 'Shared note',
      body: 'Hello from both of us',
      actionItems: [],
    };
    rerender(<NotesBody plc={plc} />);

    expect(bodyText()).toBe('Hello from both of us');
  });

  it('routes action-item edits into the CRDT', () => {
    render(<NotesBody plc={plc} />);

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Show action items' })[0]
    );
    fireEvent.click(screen.getByTestId('action-items'));

    expect(setActionItemsMock).toHaveBeenCalledTimes(1);
    expect(updateNoteMock).not.toHaveBeenCalled();
  });

  it('shows canonical text read-only until the snapshot has loaded', () => {
    crdtStatus = 'loading';
    render(<NotesBody plc={plc} />);

    // Not the empty CRDT doc — the note as Firestore already has it.
    expect(bodyText()).toBe('Hello');
    expect(bodyBox().getAttribute('contenteditable')).toBe('false');
  });

  it('ignores edits attempted before the snapshot has loaded', () => {
    crdtStatus = 'loading';
    render(<NotesBody plc={plc} />);

    typeBody('too early');

    expect(setBodyMock).not.toHaveBeenCalled();
    expect(updateNoteMock).not.toHaveBeenCalled();
  });
});

describe('NotesBody rich text editor', () => {
  beforeEach(() => {
    notes = [noteAt('## Agenda\n- **Tech** tips\nplain line', 1000, 1)];
    crdtContent = {
      title: 'Shared note',
      body: '## Agenda\n- **Tech** tips\nplain line',
      actionItems: [],
    };
  });

  it('opens straight into formatted, editable text with no preview toggle', () => {
    render(<NotesBody plc={plc} />);
    const box = bodyBox();
    expect(box.getAttribute('contenteditable')).toBe('true');
    expect(box.querySelector('h2')?.textContent).toBe('Agenda');
    expect(box.querySelector('li strong')?.textContent).toBe('Tech');
    expect(screen.queryByLabelText('Preview formatted note')).toBeNull();
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeTruthy();
  });

  it('does not write anything just from opening a note', () => {
    render(<NotesBody plc={plc} />);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(updateNoteMock).not.toHaveBeenCalled();
  });

  it('keeps the rich editor and writes through the CRDT', () => {
    crdtContent = { title: 'Shared note', body: 'Hello', actionItems: [] };
    render(<NotesBody plc={plc} />);
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeTruthy();
    const box = screen.getByRole('textbox', { name: 'Note' });
    const p = box.querySelector('p');
    if (!p) throw new Error('missing paragraph');
    p.textContent = 'Hello team';
    fireEvent.input(box);
    expect(setBodyMock).toHaveBeenCalledWith('Hello team');
    expect(updateNoteMock).not.toHaveBeenCalled();
  });
});

describe('NotesBody meeting recording', () => {
  it('puts Record in the rich editor toolbar', () => {
    render(<NotesBody plc={plc} />);
    const toolbar = screen.getByRole('toolbar');
    expect(
      toolbar.contains(screen.getByRole('button', { name: 'Record' }))
    ).toBe(true);
  });

  it('starts recording and turns a freeform note into a meeting note', async () => {
    render(<NotesBody plc={plc} />);
    fireEvent.click(screen.getByRole('button', { name: 'Record' }));
    expect(recorderStart).toHaveBeenCalledWith({
      plcId: 'plc1',
      noteId: 'n1',
      recorderUid: 'me',
    });
    await act(async () => {
      vi.advanceTimersByTime(600);
      await Promise.resolve();
    });
    expect(updateNoteMock).toHaveBeenCalledWith(
      'n1',
      { kind: 'meeting' },
      { expectedVersion: 1 }
    );
  });
});

describe('NotesBody with notes and docs in one list', () => {
  const pacingDoc: PlcDoc = {
    id: 'd1',
    title: 'Pacing guide',
    url: 'https://docs.google.com/document/d/pacing/edit',
    createdBy: 'them',
    createdByName: 'Them',
    createdAt: 0,
    updatedAt: 500,
  };

  it('lists linked Google Docs with the notes and opens one in the pane', () => {
    docs = [pacingDoc];
    render(<NotesBody plc={plc} />);
    fireEvent.click(screen.getByText('Pacing guide'));
    expect(
      screen.getAllByTitle('Pacing guide').map((el) => el.tagName)
    ).toContain('IFRAME');
  });

  it('offers a meeting note, a blank note and a Google Doc from New', () => {
    render(<NotesBody plc={plc} />);
    expect(screen.queryByText('Meeting')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /New/ }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(
      ['Meeting note', 'Blank note', 'Link a Google Doc']
    );
  });

  it('Open in Docs opens the doc made for the note', async () => {
    const tab = { opener: {}, location: { href: '' }, close: vi.fn() };
    const openSpy = vi
      .spyOn(window, 'open')
      .mockReturnValue(tab as unknown as Window);
    render(<NotesBody plc={plc} />);
    fireEvent.click(screen.getByText('Open in Docs'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(getOrCreateDocUrlMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'n1' }),
      expect.objectContaining({ title: 'Shared note', body: 'Hello' })
    );
    expect(tab.location.href).toBe(
      'https://docs.google.com/document/d/made/edit'
    );
    expect(tab.opener).toBeNull();
    openSpy.mockRestore();
  });
});

describe('NotesBody with blocks from the Teams redesign', () => {
  const blocks: PlcNoteBlock[] = [
    {
      id: 'b1',
      kind: 'decision',
      section: 'Decisions',
      text: 'Reteach fractions Friday',
      status: 'open',
      createdBy: 'them',
      createdAt: 0,
    },
    {
      id: 'b2',
      kind: 'agenda',
      section: '',
      text: 'Review CFA',
      createdBy: 'them',
      createdAt: 0,
    },
    {
      id: 'b3',
      kind: 'data',
      section: 'Data',
      assessmentId: 'a1',
      createdBy: 'them',
      createdAt: 0,
    },
  ];

  it('shows decision, agenda and data blocks read-only under the body', () => {
    notes = [
      {
        ...noteAt('## Data\n\n## Decisions\nnotes', 1000, 1),
        blocks,
      },
    ];
    render(<NotesBody plc={plc} />);
    expect(screen.getByText('Reteach fractions Friday')).toBeTruthy();
    expect(screen.getByText('Review CFA')).toBeTruthy();
    expect(screen.getByText('Unit 3 CFA')).toBeTruthy();
    expect(screen.queryByLabelText('Remove block')).toBeNull();
    expect(liveHooks.assessments).toHaveBeenLastCalledWith('plc1');
  });

  it('loads no team data for a note without blocks', () => {
    liveHooks.assessments.mockClear();
    render(<NotesBody plc={plc} />);
    expect(screen.queryByTestId('note-blocks')).toBeNull();
    expect(liveHooks.assessments).toHaveBeenLastCalledWith(null);
  });

  it('passes the blocks to Open in Docs', async () => {
    notes = [{ ...noteAt('## Decisions\n', 1000, 1), blocks }];
    const tab = { opener: {}, location: { href: '' }, close: vi.fn() };
    const openSpy = vi
      .spyOn(window, 'open')
      .mockReturnValue(tab as unknown as Window);
    render(<NotesBody plc={plc} />);
    fireEvent.click(screen.getByText('Open in Docs'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(getOrCreateDocUrlMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'n1' }),
      expect.objectContaining({
        blocks: expect.arrayContaining([
          expect.objectContaining({
            kind: 'decision',
            text: 'Reteach fractions Friday',
          }),
          expect.objectContaining({ kind: 'data', title: 'Unit 3 CFA' }),
        ]),
      })
    );
    openSpy.mockRestore();
  });
});
