import React from 'react';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import type {
  Plc,
  PlcAssessmentAggregate,
  PlcCommonAssessment,
  PlcMember,
  PlcQuizEntry,
} from '@/types';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (_k: string, o?: Record<string, unknown>) => {
      let template = (o?.defaultValue as string) ?? _k;
      if (o) {
        for (const [key, value] of Object.entries(o)) {
          template = template.replace(
            new RegExp(`{{${key}}}`, 'g'),
            String(value)
          );
        }
      }
      return template;
    },
  }),
}));

const addToast = vi.fn();
const addWidget = vi.fn();
const updateWidget = vi.fn();
const bringToFront = vi.fn();
const setPendingQuizReveal = vi.fn();
let mockBoardWidgets: { id: string; type: string; minimized?: boolean }[] = [];
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    addToast,
    activeDashboard: { widgets: mockBoardWidgets },
    addWidget,
    updateWidget,
    bringToFront,
    setPendingQuizReveal,
  }),
}));

let mockCanAccessPaper = true;
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'uid-alice' },
    canAccessFeature: () => mockCanAccessPaper,
    getAssignmentMode: () => 'submissions',
  }),
}));

const libraryAssignProps = vi.fn();
vi.mock('@/components/plc/PlcNewQuizAssignmentModal', () => ({
  PlcNewQuizAssignmentModal: (props: Record<string, unknown>) => {
    libraryAssignProps(props);
    return <div data-testid="library-assign-modal" />;
  },
}));

let mockPaperSheetsOn = true;
vi.mock('@/hooks/usePaperAnswerSheetsSettings', () => ({
  usePaperAnswerSheetsSettings: () => ({ enabled: mockPaperSheetsOn }),
}));

let mockGroups = new Map<string, { participants: Record<string, unknown> }>();
vi.mock('@/hooks/useSyncedQuizGroups', () => ({
  useSyncedQuizGroupsByIds: () => ({ groups: mockGroups, loading: false }),
}));

const teammatePrintProps = vi.fn();
vi.mock('@/components/plc/PlcTeammatePrintModal', () => ({
  PlcTeammatePrintModal: (props: Record<string, unknown>) => {
    teammatePrintProps(props);
    return <div data-testid="teammate-print-modal" />;
  },
}));

let promptResult: string | null = 'Renamed CFA';
const showPrompt = vi.fn(() => Promise.resolve(promptResult));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showPrompt }),
}));

const updateAssessment = vi.fn(() => Promise.resolve());
const archiveQuiz = vi.fn(() => Promise.resolve());
const restoreQuiz = vi.fn(() => Promise.resolve());
let mockCanEdit = true;
let mockAggregatesSlice: {
  data: PlcAssessmentAggregate[];
  loading: boolean;
  error: Error | null;
  enabled: boolean;
};
let mockAssessmentsSlice: {
  data: PlcCommonAssessment[];
  loading: boolean;
  error: Error | null;
  enabled: boolean;
};
let mockMembers: PlcMember[] = [];
vi.mock('@/context/usePlcContext', () => ({
  useCanEditPlcContent: () => mockCanEdit,
  usePlcActions: () => ({ updateAssessment, archiveQuiz, restoreQuiz }),
  usePlcAggregatesData: () => mockAggregatesSlice,
  usePlcAssessmentsData: () => mockAssessmentsSlice,
  usePlcMembers: () => mockMembers,
}));

let mockLibrary: PlcQuizEntry[] = [];
vi.mock('@/hooks/usePlcQuizzes', () => ({
  usePlcQuizzes: () => ({ quizzes: mockLibrary, loading: false, error: null }),
}));

const mockMoveEntry = vi.fn().mockResolvedValue(undefined);
const mockReorderEntries = vi.fn().mockResolvedValue(undefined);
vi.mock('@/hooks/usePlcVideoActivities', () => ({
  usePlcVideoActivities: () => ({ videoActivities: [] }),
}));

vi.mock('@/hooks/usePlcFolders', () => ({
  usePlcFolders: () => ({
    folders: [],
    loading: false,
    error: null,
    createFolder: vi.fn().mockResolvedValue('f1'),
    renameFolder: vi.fn(),
    moveFolder: vi.fn(),
    deleteFolder: vi.fn(),
    reorderSiblings: vi.fn(),
    moveItem: vi.fn(),
    moveEntry: mockMoveEntry,
    reorderEntries: mockReorderEntries,
  }),
}));

const importQuiz = vi.fn();
const assignQuiz = vi.fn();
const editQuiz = vi.fn();
const openVersionHistory = vi.fn();
const openSharePicker = vi.fn();
let mockInLibraryGroups: string[] = [];
let mockDriveConnected = true;
vi.mock('@/hooks/usePlcQuizActions', () => ({
  usePlcQuizActions: () => ({
    importQuiz,
    reimportQuiz: importQuiz,
    assignQuiz,
    editQuiz,
    openVersionHistory,
    openSharePicker,
    busyRowId: null,
    busy: false,
    isDriveConnected: mockDriveConnected,
    isInLibrary: (groupId: string) => mockInLibraryGroups.includes(groupId),
    modals: <div data-testid="quiz-action-modals" />,
  }),
}));

const spaNavigate = vi.fn<(path: string) => void>();
vi.mock('@/utils/plcPath', async (importActual) => {
  const actual = await importActual<typeof import('@/utils/plcPath')>();
  return {
    ...actual,
    spaNavigate: (p: string) => {
      spaNavigate(p);
    },
  };
});

const dndProps = vi.hoisted(() => ({
  current: null as null | {
    itemIds: string[];
    onReorder?: (ids: string[]) => Promise<void> | void;
  },
}));
vi.mock(
  '@/components/common/library/LibraryDndContext',
  async (importActual) => {
    const actual =
      await importActual<
        typeof import('@/components/common/library/LibraryDndContext')
      >();
    return {
      LibraryDndContext: (
        props: React.ComponentProps<typeof actual.LibraryDndContext>
      ) => {
        dndProps.current = props;
        return <actual.LibraryDndContext {...props} />;
      },
    };
  }
);

import { PlcAssessmentList } from '@/components/plc/assessments/PlcAssessmentList';

const plc: Plc = {
  id: 'plc-1',
  name: 'English 9',
  leadUid: 'uid-alice',
  members: {},
  memberUids: ['uid-alice', 'uid-bob', 'uid-carol'],
  memberEmails: {},
  createdAt: 1000,
  updatedAt: 2000,
};

const members: PlcMember[] = ['uid-alice', 'uid-bob', 'uid-carol'].map(
  (uid) => ({
    uid,
    email: `${uid}@school.edu`,
    displayName: uid,
    role: 'member',
    joinedAt: 1000,
    status: 'active',
  })
);

function makeAggregate(
  overrides: Partial<PlcAssessmentAggregate> = {}
): PlcAssessmentAggregate {
  return {
    assessmentId: 'a-scored',
    schemaVersion: 2,
    teacherCount: 2,
    studentCount: 40,
    teamAveragePercent: 72,
    scoredStudentCount: 40,
    sessionCount: 2,
    linkedSessionCount: 2,
    publishedSessionCount: 2,
    perQuestion: [],
    contributorUids: [],
    ranAt: 5_000_000,
    ...overrides,
  };
}

function makeAssessment(
  overrides: Partial<PlcCommonAssessment> = {}
): PlcCommonAssessment {
  return {
    id: 'a-scored',
    title: 'Fractions CFA',
    kind: 'quiz',
    syncGroupId: 'g-scored',
    status: 'active',
    createdBy: 'uid-alice',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  };
}

function makeEntry(overrides: Partial<PlcQuizEntry> = {}): PlcQuizEntry {
  return {
    id: 'lib-1',
    title: 'Ratios warm-up',
    questionCount: 6,
    syncGroupId: 'g-lib',
    sharedBy: 'uid-bob',
    sharedByEmail: 'bob@school.edu',
    sharedByName: 'Bob',
    sharedAt: 900,
    updatedAt: 900,
    ...overrides,
  };
}

function setDefaults() {
  mockCanEdit = true;
  mockCanAccessPaper = true;
  mockBoardWidgets = [];
  addWidget.mockClear();
  updateWidget.mockClear();
  bringToFront.mockClear();
  setPendingQuizReveal.mockClear();
  mockPaperSheetsOn = true;
  teammatePrintProps.mockClear();
  promptResult = 'Renamed CFA';
  mockMembers = members;
  mockGroups = new Map();
  mockInLibraryGroups = [];
  mockDriveConnected = true;
  mockLibrary = [
    makeEntry(),
    makeEntry({ id: 'lib-2', syncGroupId: 'g-scored' }),
  ];
  mockAssessmentsSlice = {
    data: [
      makeAssessment(),
      makeAssessment({
        id: 'a-running',
        title: 'Decimals quiz',
        syncGroupId: 'g-running',
      }),
      makeAssessment({
        id: 'a-idle',
        title: 'Percents exit ticket',
        syncGroupId: 'g-idle',
      }),
    ],
    loading: false,
    error: null,
    enabled: true,
  };
  mockAggregatesSlice = {
    data: [
      makeAggregate({
        schemaVersion: 3,
        perTarget: [
          {
            targetId: 'target-fractions',
            kind: 'plc',
            code: 'LT-1',
            label: 'Model fractions',
            questionIds: ['q1'],
            attempted: 20,
            correctPercent: 75,
            lowSample: false,
          },
        ],
      }),
      makeAggregate({
        assessmentId: 'a-running',
        scoredStudentCount: 0,
        studentCount: 12,
        teacherCount: 1,
        schemaVersion: 3,
        perTarget: [
          {
            targetId: 'target-decimals',
            kind: 'plc',
            code: 'LT-2',
            label: 'Model decimals',
            questionIds: ['q1'],
            attempted: 12,
            correctPercent: 60,
            lowSample: false,
          },
        ],
      }),
    ],
    loading: false,
    error: null,
    enabled: true,
  };
  addToast.mockReset();
  updateAssessment.mockClear();
  archiveQuiz.mockClear();
  restoreQuiz.mockClear();
  spaNavigate.mockReset();
  showPrompt.mockClear();
  importQuiz.mockClear();
  assignQuiz.mockClear();
  editQuiz.mockClear();
  openVersionHistory.mockClear();
  openSharePicker.mockClear();
}

function rowByTitle(title: string): HTMLElement {
  const row = screen
    .getAllByTestId('assessment-row')
    .find((r) => r.textContent?.includes(title));
  if (!row) throw new Error(`row ${title} not found`);
  return row;
}

function openKebab(row: HTMLElement) {
  fireEvent.click(
    within(row).getByRole('button', { name: /More actions for/ })
  );
}

describe('PlcAssessmentList', () => {
  beforeEach(setDefaults);

  it('renders one row per assessment plus library-only rows with badges', () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    expect(screen.getAllByTestId('assessment-row')).toHaveLength(4);
    const badge = (title: string) =>
      within(rowByTitle(title))
        .getByTestId('assessment-status')
        .getAttribute('data-status');
    expect(badge('Fractions CFA')).toBe('scored');
    expect(badge('Decimals quiz')).toBe('inProgress');
    expect(badge('Percents exit ticket')).toBe('notStarted');
    expect(badge('Ratios warm-up')).toBe('notStarted');
    expect(rowByTitle('Fractions CFA')).toHaveTextContent('2 of 3 teachers');
    expect(rowByTitle('Ratios warm-up')).toHaveTextContent('No results yet');
  });

  it('renders a video assessment row with the video icon', () => {
    mockAssessmentsSlice = {
      ...mockAssessmentsSlice,
      data: [
        makeAssessment({
          id: 'v1',
          kind: 'video-activity',
          syncGroupId: 'g-vid',
          title: 'Cell video check',
        }),
      ],
    };
    mockLibrary = [];
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    const row = rowByTitle('Cell video check');
    expect(row.querySelector('svg.lucide-video')).not.toBeNull();
    expect(row.querySelector('svg.lucide-book-open')).toBeNull();
  });

  it('shows the "In your library" badge only for imported sync groups', () => {
    mockInLibraryGroups = ['g-lib'];
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    expect(rowByTitle('Ratios warm-up')).toHaveTextContent('In your library');
    expect(rowByTitle('Decimals quiz')).not.toHaveTextContent(
      'In your library'
    );
  });

  it('opens the live monitor from an In progress chip and closes the page', () => {
    mockInLibraryGroups = ['g-running'];
    mockBoardWidgets = [{ id: 'w-quiz', type: 'quiz', minimized: true }];
    const onClose = vi.fn();
    render(<PlcAssessmentList plc={plc} onCloseDashboard={onClose} />);
    fireEvent.click(
      within(rowByTitle('Decimals quiz')).getByRole('button', {
        name: 'Open the live monitor',
      })
    );
    expect(setPendingQuizReveal).toHaveBeenCalledWith({
      syncGroupId: 'g-running',
      target: 'monitor',
      widgetId: 'w-quiz',
    });
    expect(updateWidget).toHaveBeenCalledWith('w-quiz', { minimized: false });
    expect(bringToFront).toHaveBeenCalledWith('w-quiz');
    expect(addWidget).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(spaNavigate).not.toHaveBeenCalled();
  });

  it('adds a Quiz widget and shows the library from the In your library chip', () => {
    mockInLibraryGroups = ['g-scored'];
    const onClose = vi.fn();
    render(<PlcAssessmentList plc={plc} onCloseDashboard={onClose} />);
    const buttons = within(rowByTitle('Fractions CFA')).getAllByRole('button', {
      name: 'Show in my Quiz library',
    });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1]);
    expect(setPendingQuizReveal).toHaveBeenCalledWith({
      syncGroupId: 'g-scored',
      target: 'library',
      widgetId: null,
    });
    expect(addWidget).toHaveBeenCalledWith('quiz');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('filters with the status chips and the search box', () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Scored' }));
    expect(screen.getAllByTestId('assessment-row')).toHaveLength(1);
    expect(screen.getByText('Fractions CFA')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.change(screen.getByLabelText('Search assessments'), {
      target: { value: 'DECIMALS' },
    });
    expect(screen.getAllByTestId('assessment-row')).toHaveLength(1);

    fireEvent.change(screen.getByLabelText('Search assessments'), {
      target: { value: 'zzz' },
    });
    expect(
      screen.getByText('No assessments match this filter.')
    ).toBeInTheDocument();
  });

  it('renders target chips and filters assessments by target', () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    expect(rowByTitle('Fractions CFA')).toHaveTextContent('LT-1');
    expect(rowByTitle('Decimals quiz')).toHaveTextContent('LT-2');
    fireEvent.change(screen.getByLabelText('Filter by target'), {
      target: { value: 'target-decimals' },
    });
    expect(screen.getAllByTestId('assessment-row')).toHaveLength(1);
    expect(screen.getByText('Decimals quiz')).toBeInTheDocument();
  });

  it('shows archived rows only under the Archived chip', () => {
    mockAssessmentsSlice.data = [
      makeAssessment({ id: 'a-old', title: 'Old CFA', status: 'closed' }),
      makeAssessment(),
    ];
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    expect(screen.queryByText('Old CFA')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
    expect(screen.getAllByTestId('assessment-row')).toHaveLength(1);
    expect(screen.getByText('Old CFA')).toBeInTheDocument();
  });

  it('shows the archived empty state when nothing is archived', () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
    expect(screen.getByText('No archived assessments.')).toBeInTheDocument();
  });

  it('navigates to the detail route when an assessment row is clicked', () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    fireEvent.click(
      within(rowByTitle('Fractions CFA')).getAllByRole('button', {
        name: /Fractions CFA/,
      })[0]
    );
    expect(spaNavigate).toHaveBeenCalledWith('/plc/plc-1/assessments/a-scored');
  });

  it('offers the library actions in the kebab of a library-only row', () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    const row = rowByTitle('Ratios warm-up');
    openKebab(row);
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'Add to my library' })
    );
    expect(importQuiz).toHaveBeenCalledWith(
      expect.objectContaining({ plcQuizId: 'lib-1', syncGroupId: 'g-lib' })
    );

    openKebab(row);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(editQuiz).toHaveBeenCalled();

    openKebab(row);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Version history' }));
    expect(openVersionHistory).toHaveBeenCalled();

    openKebab(row);
    expect(screen.queryByRole('menuitem', { name: 'Rename' })).toBeNull();
  });

  const printMenuItem = 'Print response sheets for a teammate';

  it('offers printing for a teammate once every gate passes', () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    const row = rowByTitle('Ratios warm-up');
    openKebab(row);
    fireEvent.click(screen.getByRole('menuitem', { name: printMenuItem }));
    expect(screen.getByTestId('teammate-print-modal')).toBeInTheDocument();
    const props = teammatePrintProps.mock.calls[0][0] as {
      plcQuizId: string;
      teammates: PlcMember[];
    };
    expect(props.plcQuizId).toBe('lib-1');
    expect(props.teammates.map((m) => m.uid)).toEqual(['uid-bob', 'uid-carol']);
  });

  it('leaves a viewer out of the picker unless already in the quiz group', () => {
    const viewer = (uid: string): PlcMember => ({
      ...members[1],
      uid,
      email: `${uid}@school.edu`,
      displayName: uid,
      role: 'viewer',
    });
    mockMembers = [...members, viewer('uid-vera'), viewer('uid-vic')];
    mockGroups = new Map([['g-lib', { participants: { 'uid-vic': {} } }]]);
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    openKebab(rowByTitle('Ratios warm-up'));
    fireEvent.click(screen.getByRole('menuitem', { name: printMenuItem }));
    const props = teammatePrintProps.mock.calls.at(-1)?.[0] as {
      teammates: PlcMember[];
    };
    expect(props.teammates.map((m) => m.uid)).toEqual([
      'uid-bob',
      'uid-carol',
      'uid-vic',
    ]);
  });

  it('hides the teammate print action when a gate is closed', () => {
    const hidden = () => {
      const { unmount } = render(
        <PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />
      );
      const row = rowByTitle('Ratios warm-up');
      openKebab(row);
      const item = screen.queryByRole('menuitem', { name: printMenuItem });
      unmount();
      return item === null;
    };

    mockPaperSheetsOn = false;
    expect(hidden()).toBe(true);
    setDefaults();

    mockCanAccessPaper = false;
    expect(hidden()).toBe(true);
    setDefaults();

    const off = { ...plc, features: { printForTeammates: false } } as Plc;
    const { unmount } = render(
      <PlcAssessmentList plc={off} onCloseDashboard={vi.fn()} />
    );
    const row = rowByTitle('Ratios warm-up');
    openKebab(row);
    expect(screen.queryByRole('menuitem', { name: printMenuItem })).toBeNull();
    unmount();
  });

  it('assigns a row through the quiz actions hook', () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    fireEvent.click(
      within(rowByTitle('Ratios warm-up')).getByRole('button', {
        name: 'Assign to my classes',
      })
    );
    expect(assignQuiz).toHaveBeenCalledWith(
      expect.objectContaining({ plcQuizId: 'lib-1' })
    );
  });

  it('renames through the prompt', async () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    const row = rowByTitle('Fractions CFA');
    openKebab(row);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    await vi.waitFor(() =>
      expect(updateAssessment).toHaveBeenCalledWith('a-scored', {
        title: 'Renamed CFA',
      })
    );
  });

  it('archives with both ids and restores an archived row', async () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    const row = rowByTitle('Fractions CFA');
    openKebab(row);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Archive' }));
    await vi.waitFor(() =>
      expect(archiveQuiz).toHaveBeenCalledWith({
        plcQuizId: 'lib-2',
        assessmentId: 'a-scored',
      })
    );
  });

  it('offers only Restore on an archived row', async () => {
    mockAssessmentsSlice.data = [
      makeAssessment({ id: 'a-old', title: 'Old CFA', status: 'closed' }),
    ];
    mockAggregatesSlice.data = [];
    mockLibrary = [];
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
    const row = rowByTitle('Old CFA');
    expect(
      within(row).queryByRole('button', { name: 'Assign to my classes' })
    ).toBeNull();
    openKebab(row);
    expect(screen.queryByRole('menuitem', { name: 'Archive' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Restore' }));
    await vi.waitFor(() =>
      expect(restoreQuiz).toHaveBeenCalledWith({
        plcQuizId: null,
        assessmentId: 'a-old',
      })
    );
  });

  it('opens the share picker from the primary button', () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Share an assessment' })
    );
    expect(openSharePicker).toHaveBeenCalled();
  });

  it('offers Assign from my library to editors', () => {
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Assign from my library' })
    );
    expect(screen.getByTestId('library-assign-modal')).toBeTruthy();
    expect(libraryAssignProps).toHaveBeenLastCalledWith(
      expect.objectContaining({ plc, assignmentMode: 'submissions' })
    );
  });

  it('hides every editor action for viewers', () => {
    mockCanEdit = false;
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    expect(screen.queryByText('Assign to my classes')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /More actions for/ })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Share an assessment' })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Assign from my library' })
    ).toBeNull();
  });

  it('shows the empty state when there are no assessments or shared quizzes', () => {
    mockAssessmentsSlice.data = [];
    mockAggregatesSlice.data = [];
    mockLibrary = [];
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    expect(screen.getByText('No assessments yet')).toBeInTheDocument();
  });

  it('saves a new order when a row is dropped on its neighbour', async () => {
    mockReorderEntries.mockClear();
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    const onReorder = dndProps.current?.onReorder;
    expect(dndProps.current?.itemIds).toEqual([
      'a-running',
      'a-scored',
      'a-idle',
      'library:g-lib',
    ]);
    await act(async () => {
      await onReorder?.(['a-scored', 'a-running', 'a-idle', 'library:g-lib']);
    });
    expect(mockReorderEntries).toHaveBeenCalledWith([
      { plcQuizId: 'lib-2', assessmentId: 'a-scored', order: 0 },
      { plcQuizId: null, assessmentId: 'a-running', order: 1 },
      { plcQuizId: null, assessmentId: 'a-idle', order: 2 },
      { plcQuizId: 'lib-1', assessmentId: null, order: 3 },
    ]);
  });

  it('shows rows in their saved order', () => {
    mockAssessmentsSlice.data = mockAssessmentsSlice.data.map((a) => ({
      ...a,
      order: a.id === 'a-scored' ? 0 : 1,
    }));
    mockLibrary = mockLibrary.map((e) => ({ ...e, order: 2 }));
    render(<PlcAssessmentList plc={plc} onCloseDashboard={vi.fn()} />);
    const titles = screen
      .getAllByTestId('assessment-row')
      .map((row) => row.querySelector('.font-bold')?.textContent);
    expect(titles[0]).toBe('Fractions CFA');
  });
});
