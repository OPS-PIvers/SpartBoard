import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { WidgetData } from '@/types';

type Props = Record<string, Record<string, unknown>>;

const state = vi.hoisted(
  (): { previous: boolean; props: unknown; controller: unknown } => ({
    previous: false,
    props: null,
    controller: null,
  })
);

vi.mock('@/hooks/usePreviousQuizLibrary', () => ({
  usePreviousQuizLibrary: () => state.previous,
}));
vi.mock(
  '@/components/widgets/QuizWidget/controller/useQuizWidgetController',
  () => ({
    useQuizWidgetController: (given: object) =>
      Object.assign(state.controller as object, given),
  })
);
vi.mock('@/components/widgets/QuizWidget/components/QuizManager', () => ({
  QuizManager: (props: unknown) => {
    state.props = props;
    return <div data-testid="quiz-library" />;
  },
}));
vi.mock(
  '@/components/widgets/QuizWidget/screens/QuizLibraryScreen',
  async (load) => {
    const real =
      await load<
        typeof import('@/components/widgets/QuizWidget/screens/QuizLibraryScreen')
      >();
    return {
      QuizLibraryScreen: (
        props: React.ComponentProps<typeof real.QuizLibraryScreen>
      ) => (
        <div data-testid="own-screen">
          <real.QuizLibraryScreen {...props} />
        </div>
      ),
    };
  }
);

vi.mock('@/components/widgets/QuizWidget/components/QuizEditorModal', () => ({
  QuizEditorModal: () => null,
}));
vi.mock('@/components/widgets/QuizWidget/components/BankEditorModal', () => ({
  BankEditorModal: () => null,
}));

vi.mock('@/components/widgets/QuizWidget/screens/QuizSharedDialogs', () => ({
  QuizAssignmentSettings: () => null,
  QuizPublishDialogs: () => null,
  QuizSharePlcResultsDialog: () => null,
  QuizPrintedQueueDialog: () => null,
}));

import { QuizLibraryPageView } from '@/components/widgets/QuizWidget/Widget';

const ACTION =
  /^(on|set|handle|open|close|clear|save|load|move|remove|share|unshare|reorder|resolve|request|print|reprint|sync|add|duplicate|pick|with|delete|is[A-Z]\w*(Copy|ing)$)/;

const group = (known: Record<string, unknown> = {}) => {
  const made: Record<string, unknown> = { ...known };
  return new Proxy(made, {
    get: (target, key) => {
      if (typeof key !== 'string') return undefined;
      if (!(key in target) && ACTION.test(key)) target[key] = vi.fn();
      return target[key];
    },
  });
};

const widget = { id: 'w1', type: 'quiz' } as unknown as WidgetData;

const makeController = () =>
  group({
    view: 'manager',
    config: { managerTab: 'library' },
    isReview: false,
    user: { uid: 't1', displayName: 'Teacher' },
    googleAccessToken: 'token',
    canAccessFeature: () => true,
    rosters: [],
    plcs: [],
    syncedGroups: [],
    kindAssignments: [],
    can: group({
      canImportDocuments: true,
      canUseAiReader: true,
      bankAiAllowed: true,
      canAssignToClassroom: true,
    }),
    paperGates: group({
      paperSheets: { enabled: true },
      paperUid: 't1',
      writtenOnPaperOn: true,
      printedVersionsOn: true,
      paperCopiesMenuOn: true,
    }),
    quizLibrary: group({ quizzes: [], loading: false, isDriveConnected: true }),
    quizFolders: group({ quizFolders: [] }),
    loader: group({ loadedQuizData: null, loadingQuizData: false }),
    pickers: group(),
    imports: group({ schoologyInbox: group({ items: [] }) }),
    bankLibrary: group({
      banks: [],
      sharedBankSources: [],
      districtBankSources: [],
      bankFolders: [],
      editingBank: null,
      editingBankMeta: null,
      shareBankTarget: null,
      bankDelete: group({ folderActions: () => undefined }),
      bankDuplicate: group(),
    }),
    district: group({
      districtItems: [],
      districtFolders: [],
      districtItemFolderIds: new Map(),
      districtBankItemIds: new Set(),
      districtFoldersOn: true,
      districtLibraryOpen: false,
    }),
    assignmentsApi: group({ assignments: [], loading: false }),
    settings: group({
      editingAssignment: null,
      pendingAssignmentSetupId: null,
    }),
    live: group({ session: null }),
    scoreboard: group({ hasConnectionTabHere: false }),
    publish: group({ bulkPublish: group() }),
    plcShare: group({ shareWithPlcTitle: null, folderPlcShare: group() }),
    syncConflict: group({ syncConflicts: [] }),
    editor: group({ editingQuiz: null, editingMeta: null }),
    paperTools: group({ paperOcr: null, answerKeyFill: null }),
    paperPrint: group({ paperGroupReprint: null, paperReprint: null }),
    paperAssign: group({
      paperPrintQuiz: null,
      paperPrintMeta: null,
      paperPrintResolved: null,
      paperImport: null,
      printAssign: { plcs: [] },
      looseStackQuizIds: new Set(),
    }),
    classroom: group({ assigningToClassroom: null }),
    studentPreview: group({ studentView: null }),
    actions: group({
      linkShare: group(),
      quizAssign: group(),
      archiveActions: group(),
      syncActions: group(),
      quizDelete: group(),
      quizDuplicate: group(),
      quizExport: group(),
      reviewLaunch: group({ modal: null }),
    }),
  });

const shape = (props: Props) =>
  Object.fromEntries(
    Object.entries(props).map(([name, values]) => [
      name,
      Object.fromEntries(
        Object.entries(values).map(([key, value]) => [
          key,
          typeof value === 'function' && !vi.isMockFunction(value)
            ? value.toString().replace(/__vite_ssr_import_\d+__/g, '')
            : value,
        ])
      ),
    ])
  );

const open = (previous: boolean) => {
  state.previous = previous;
  const { unmount } = render(
    <QuizLibraryPageView widget={widget} backLabel="Back" />
  );
  expect(screen.getByTestId('quiz-library')).toBeInTheDocument();
  const ownScreen = screen.queryByTestId('own-screen') !== null;
  unmount();
  return { ownScreen, props: state.props as Props };
};

describe('previous Quiz library switch', () => {
  beforeEach(() => {
    state.controller = makeController();
  });

  it('opens the library screen while the switch is off and the earlier copy while it is on', () => {
    expect(open(false).ownScreen).toBe(true);
    expect(open(true).ownScreen).toBe(false);
  });

  it('gives the library the same props either way', () => {
    const now = open(false).props;
    const before = open(true).props;
    expect(Object.keys(now)).toHaveLength(9);
    expect(shape(now)).toEqual(shape(before));
  });
});
