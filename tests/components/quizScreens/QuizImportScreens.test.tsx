import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { QuizImportScreens } from '@/components/widgets/QuizWidget/screens/QuizImportScreens';
import {
  offerImportHandoff,
  resetImportHandoffsForTest,
} from '@/components/import/importHandoff';
import { openImportScreen } from '@/components/widgets/QuizWidget/screens/openImportScreen';
import type { QuizWidgetController } from '@/components/widgets/QuizWidget/controller/useQuizWidgetController';

const seen = vi.hoisted((): { schoology: unknown } => ({ schoology: null }));
vi.mock(
  '@/components/widgets/QuizWidget/components/SchoologyInboxModal',
  () => ({
    SchoologyInboxModal: (props: unknown) => {
      seen.schoology = props;
      return null;
    },
  })
);
interface CartridgeProps {
  onClose: (summary?: { saved: number }) => void;
}
const cartridge = vi.hoisted((): { props: unknown } => ({ props: null }));
vi.mock(
  '@/components/widgets/QuizWidget/components/CartridgeBankImportModal',
  () => ({
    CartridgeBankImportModal: (props: unknown) => {
      cartridge.props = props;
      return null;
    },
  })
);
vi.mock('@/components/common/library/importer', () => ({
  ImportWizard: () => null,
}));

interface SchoologyProps {
  banks: {
    save: (
      data: Record<string, unknown>,
      opts: { folderId: string | null; replaces?: { driveFileId: string } }
    ) => Promise<void>;
  };
  quizzes: {
    save: (
      data: { id: string },
      opts: { folderId: string | null; replaces?: { driveFileId: string } }
    ) => Promise<void>;
  };
  onClose: (summary?: { saved: number }) => void;
}

const file = new File(['x'], 'export.imscc');
const handoff = (target: string) => ({ id: 'h1', target });

function controllerWith({
  view = 'manager',
  imports = {},
  editingQuiz = null,
  schoologyAllowed = true,
}: {
  view?: string;
  imports?: Record<string, unknown>;
  editingQuiz?: unknown;
  schoologyAllowed?: boolean;
} = {}) {
  const spies = {
    saveQuiz: vi.fn().mockResolvedValue({ id: 'saved-quiz' }),
    saveBank: vi.fn().mockResolvedValue(undefined),
    moveQuizItem: vi.fn().mockResolvedValue(undefined),
    addToast: vi.fn(),
    setSchoologyReviewOpen: vi.fn(),
  };
  const controller = {
    view,
    widget: { id: 'w1' },
    setView: vi.fn(),
    addToast: spies.addToast,
    can: { canImportFromSchoology: schoologyAllowed },
    editor: { editingQuiz },
    quizLibrary: {
      quizzes: [],
      loadQuizData: vi.fn(),
      saveQuiz: spies.saveQuiz,
    },
    quizFolders: {
      quizFolders: [],
      moveQuizItem: spies.moveQuizItem,
      createQuizFolder: vi.fn(),
    },
    pickers: { driveService: null, stimulusUploader: null },
    bankLibrary: {
      banks: [],
      bankFolders: [],
      editingBank: null,
      saveBank: spies.saveBank,
      loadBankData: vi.fn(),
      createBankFolder: vi.fn(),
    },
    imports: {
      bankImportOpen: false,
      bankCartridge: null,
      quizCartridge: null,
      schoologyReviewOpen: false,
      pendingHandoff: null,
      savedCartridgeQuizzes: { current: new Map<string, string>() },
      schoologyInbox: { items: [], loadImages: vi.fn(), remove: vi.fn() },
      setSchoologyReviewOpen: spies.setSchoologyReviewOpen,
      setBankCartridge: vi.fn(),
      setQuizCartridge: vi.fn(),
      ...imports,
    },
  } as unknown as QuizWidgetController;
  return { controller, spies };
}

describe('openImportScreen', () => {
  const everything = {
    schoologyReviewOpen: true,
    bankCartridge: file,
    quizCartridge: file,
    bankImportOpen: true,
  };

  it('keeps the order: Schoology, bank file, quiz file, bank, quiz', () => {
    const order = [
      everything,
      { ...everything, schoologyReviewOpen: false },
      { ...everything, schoologyReviewOpen: false, bankCartridge: null },
      { bankImportOpen: true },
      {},
    ].map((imports) =>
      openImportScreen(controllerWith({ view: 'import', imports }).controller)
    );
    expect(order).toEqual([
      'schoology',
      'bankCartridge',
      'quizCartridge',
      'bank',
      'quiz',
    ]);
  });

  it('skips the Schoology review when the teacher cannot import from it', () => {
    const { controller } = controllerWith({
      imports: { schoologyReviewOpen: true },
      schoologyAllowed: false,
    });
    expect(openImportScreen(controller)).toBeNull();
  });

  it('opens a waiting handoff from the library only, and never over the editor', () => {
    const imports = { pendingHandoff: handoff('quiz') };
    const open = (over: Parameters<typeof controllerWith>[0]) =>
      openImportScreen(controllerWith({ imports, ...over }).controller);
    expect(open({})).toBe('quiz');
    expect(open({ imports: { pendingHandoff: handoff('questionBank') } })).toBe(
      'bank'
    );
    expect(open({ view: 'monitor' })).toBeNull();
    expect(open({ editingQuiz: { id: 'q1' } })).toBeNull();
  });
});

describe('Schoology review', () => {
  const open = () => {
    const made = controllerWith({ imports: { schoologyReviewOpen: true } });
    render(
      <QuizImportScreens controller={made.controller} screen="schoology" />
    );
    return { ...made.spies, modal: seen.schoology as SchoologyProps };
  };

  beforeEach(() => {
    seen.schoology = null;
  });

  it('saves a bank without the fields that belong to a quiz', async () => {
    const { modal, saveBank } = open();
    await modal.banks.save(
      {
        id: 'b1',
        title: 'Cells',
        questions: [],
        order: ['a'],
        sections: [],
        bankSlots: [],
        paperSheetStimuli: {},
      },
      { folderId: 'f1' }
    );
    expect(saveBank).toHaveBeenCalledWith(
      { id: 'b1', title: 'Cells', questions: [] },
      undefined,
      { folderId: 'f1' }
    );
  });

  it('saves a quiz once when the same item is retried', async () => {
    const { modal, saveQuiz, moveQuizItem } = open();
    await modal.quizzes.save({ id: 'q1' }, { folderId: 'f1' });
    await modal.quizzes.save({ id: 'q1' }, { folderId: 'f1' });
    expect(saveQuiz).toHaveBeenCalledTimes(1);
    expect(moveQuizItem.mock.calls).toEqual([
      ['saved-quiz', 'f1'],
      ['saved-quiz', 'f1'],
    ]);
  });

  it('says how many were saved on close', () => {
    const { modal, addToast, setSchoologyReviewOpen } = open();
    modal.onClose({ saved: 1 });
    expect(setSchoologyReviewOpen).toHaveBeenCalledWith(false);
    expect(addToast).toHaveBeenCalledWith(
      '1 item saved from Schoology.',
      'success'
    );
  });
});

describe('a dropped Schoology export', () => {
  beforeEach(() => resetImportHandoffsForTest());

  it.each([
    ['quizCartridge', 'quiz', undefined, 1],
    ['quizCartridge', 'quiz', { saved: 0 }, 1],
    ['quizCartridge', 'quiz', { saved: 2 }, 0],
    ['bankCartridge', 'questionBank', undefined, 1],
    ['bankCartridge', 'questionBank', { saved: 2 }, 0],
  ] as const)(
    'on %s, cancels the %s import only when nothing was saved (%o)',
    (screen, target, summary, cancelled) => {
      const onCancelled = vi.fn();
      offerImportHandoff({
        widgetId: 'w1',
        widgetType: 'quiz',
        target,
        source: { file },
        onCancelled,
      });
      const { controller } = controllerWith({ imports: { [screen]: file } });
      render(<QuizImportScreens controller={controller} screen={screen} />);
      (cartridge.props as CartridgeProps).onClose(summary);
      expect(onCancelled).toHaveBeenCalledTimes(cancelled);
    }
  );
});
