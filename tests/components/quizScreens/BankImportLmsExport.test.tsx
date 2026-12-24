import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QuizImportScreens } from '@/components/widgets/QuizWidget/screens/QuizImportScreens';
import type { QuizWidgetController } from '@/components/widgets/QuizWidget/controller/useQuizWidgetController';

const readQuizDocument = vi.hoisted(() => vi.fn());
vi.mock('@/utils/quizDocumentImport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/quizDocumentImport')>()),
  readQuizDocument,
}));
vi.mock('@/components/tours/web/extensionClient', () => ({
  canConnectSchoology: () => false,
  pingExtension: () => Promise.resolve(false),
}));

function bankController(canImportDocuments: boolean): QuizWidgetController {
  return {
    view: 'manager',
    widget: { id: 'w1' },
    addToast: vi.fn(),
    isReview: false,
    ensureGoogleScope: vi.fn(),
    canAccessFeature: () => false,
    can: {
      canImportFromSchoology: true,
      canImportDocuments,
      canUseQuizAi: false,
    },
    editor: { editingQuiz: null },
    quizLibrary: {
      importFromSheet: vi.fn(),
      importFromCSV: vi.fn(),
      createQuizTemplate: vi.fn(),
    },
    pickers: {
      pickSheet: vi.fn(),
      rememberDocumentImages: vi.fn(),
      latestDocumentImages: () => [],
      attachDocumentImages: vi.fn(),
    },
    bankLibrary: { editingBank: null, saveBank: vi.fn() },
    imports: {
      bankImportOpen: true,
      bankCartridge: null,
      quizCartridge: null,
      pendingHandoff: null,
      setBankImportOpen: vi.fn(),
      setBankCartridge: vi.fn(),
    },
  } as unknown as QuizWidgetController;
}

const zipFile = () => new File(['PK'], 'quiz-export.zip');

describe('Question bank import — LMS export (.zip)', () => {
  beforeEach(() => {
    readQuizDocument.mockReset();
  });

  it('looks as before while test document import is off', () => {
    render(
      <QuizImportScreens controller={bankController(false)} screen="bank" />
    );
    expect(
      screen.getByText('Drop a file here · CSV or .imscc')
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Upload import file').getAttribute('accept')
    ).toBe('.csv,.imscc');
  });

  it('refuses a .zip while test document import is off', async () => {
    render(
      <QuizImportScreens controller={bankController(false)} screen="bank" />
    );
    fireEvent.change(screen.getByLabelText('Upload import file'), {
      target: { files: [zipFile()] },
    });
    expect(
      await screen.findByText(
        'That file can’t be imported here. Choose a CSV file or a .imscc file.'
      )
    ).toBeInTheDocument();
    expect(readQuizDocument).not.toHaveBeenCalled();
  });

  it('reads a .zip with the LMS export reader while test document import is on', async () => {
    readQuizDocument.mockResolvedValue({
      title: 'Cells Check',
      questions: [],
      images: [],
      warnings: [],
    });
    render(
      <QuizImportScreens controller={bankController(true)} screen="bank" />
    );
    expect(
      screen.getByText('Drop a file here · CSV or LMS export (.zip or .imscc)')
    ).toBeInTheDocument();
    const file = zipFile();
    fireEvent.change(screen.getByLabelText('Upload import file'), {
      target: { files: [file] },
    });
    await waitFor(() =>
      expect(readQuizDocument).toHaveBeenCalledWith(
        file,
        expect.objectContaining({ fileName: 'quiz-export.zip' })
      )
    );
  });

  it('names an LMS export when refusing a file while test document import is on', async () => {
    render(
      <QuizImportScreens controller={bankController(true)} screen="bank" />
    );
    fireEvent.change(screen.getByLabelText('Upload import file'), {
      target: { files: [new File(['x'], 'notes.txt')] },
    });
    expect(
      await screen.findByText(
        'That file can’t be imported here. Select a CSV file or an LMS export (.zip or .imscc).'
      )
    ).toBeInTheDocument();
  });
});
