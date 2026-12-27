import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QuizEditorModal } from './QuizEditorModal';
import type { QuizData } from '@/types';

const { canAccessFeature } = vi.hoisted(() => ({
  canAccessFeature: vi.fn((feature: string) => feature === 'quiz-translation'),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn(() => ({
    user: { uid: 'uid-test', displayName: 'Test Teacher' },
    canAccessFeature,
    canAccessQuizMediaResponse: vi.fn(() => false),
  })),
}));

const { translationsApi } = vi.hoisted(() => ({
  translationsApi: {
    translatableIds: ['q1'],
    byLocale: {},
    loading: {},
    load: vi.fn(),
    generate: vi.fn(),
    editQuestion: vi.fn(),
    setReviewed: vi.fn(),
    save: vi.fn(),
    saveAll: vi.fn((): Promise<string | null> => Promise.resolve(null)),
    hasUnsavedChanges: false,
    editCount: 0,
    staleIds: () => [] as string[],
    cap: null,
    error: null as string | null,
    loadFailed: {},
    needsLoad: vi.fn((_locale: string) => false),
  },
}));

vi.mock('@/hooks/useQuizTranslations', () => ({
  useQuizTranslations: () => translationsApi,
}));

vi.mock('@/hooks/useQuizTranslationSettings', async () => {
  const { QUIZ_TRANSLATION_LANGUAGES, DEFAULT_QUIZ_TRANSLATION_SETTINGS } =
    await import('@/config/quizTranslation');
  return {
    useQuizTranslationSettings: () => ({
      settings: DEFAULT_QUIZ_TRANSLATION_SETTINGS,
      languages: QUIZ_TRANSLATION_LANGUAGES,
    }),
  };
});

vi.mock('@/context/useDialog', () => ({
  useDialog: vi.fn(() => ({
    showAlert: vi.fn(),
    showConfirm: vi.fn().mockResolvedValue(false),
    showPrompt: vi.fn(),
  })),
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: vi.fn(() => ({ driveService: null, userDomain: undefined })),
}));
vi.mock('@/hooks/useRubrics', () => ({
  useRubrics: () => ({
    rubrics: [],
    loading: false,
    error: null,
    saveRubric: vi.fn(),
    deleteRubric: vi.fn(),
    shareRubric: vi.fn(),
    importSharedRubric: vi.fn(),
  }),
}));

const saveOutcome = vi.hoisted(() => ({
  error: null as Error | null,
  draftToken: undefined as unknown[] | undefined,
}));

vi.mock('@/components/common/EditorWorkspace', () => ({
  EditorWorkspace: vi.fn(
    ({
      isOpen,
      isDirty,
      onSave,
      autosave,
      contextPane,
      detailPane,
    }: {
      autosave?: { draftToken: unknown[] };
      isOpen: boolean;
      isDirty: boolean;
      onSave: () => void | Promise<void>;
      contextPane: React.ReactNode;
      detailPane: React.ReactNode;
    }) => {
      saveOutcome.draftToken = autosave?.draftToken;
      return isOpen ? (
        <div data-testid="editor-workspace" data-dirty={String(isDirty)}>
          <button
            type="button"
            onClick={() => {
              void Promise.resolve(onSave()).catch((err: Error) => {
                saveOutcome.error = err;
              });
            }}
          >
            workspace-save
          </button>
          <div data-testid="context-pane">{contextPane}</div>
          <div data-testid="detail-pane">{detailPane}</div>
        </div>
      ) : null;
    }
  ),
}));

vi.mock('./QuizEditor', async () => {
  const actual =
    await vi.importActual<typeof import('./QuizEditor')>('./QuizEditor');
  return { ...actual, QuizAiOverlay: () => null };
});

const quiz: QuizData = {
  id: 'quiz-1',
  title: 'Science Review',
  questions: [
    {
      id: 'q1',
      text: 'What is photosynthesis?',
      type: 'MC',
      correctAnswer: 'A',
      incorrectAnswers: ['B', 'C', 'D'],
      timeLimit: 30,
    },
  ],
  createdAt: 1000,
  updatedAt: 2000,
};

const bankQuiz: QuizData = {
  ...quiz,
  id: 'quiz-bank',
  bankSlots: [
    {
      id: 'slot-1',
      bankId: 'bank-1',
      bankTitle: 'Bank',
      mode: 'random',
      count: 3,
    },
  ],
};

const openTab = (label: string) =>
  fireEvent.click(screen.getByRole('tab', { name: label }));

beforeEach(() => {
  vi.clearAllMocks();
  saveOutcome.error = null;
  translationsApi.byLocale = {};
  translationsApi.translatableIds = ['q1'];
  translationsApi.loadFailed = {};
  translationsApi.error = null;
  translationsApi.needsLoad.mockReturnValue(false);
  translationsApi.hasUnsavedChanges = false;
  translationsApi.editCount = 0;
  translationsApi.byLocale = {};
  translationsApi.saveAll.mockImplementation(() => Promise.resolve(null));
  canAccessFeature.mockImplementation(
    (feature: string) => feature === 'quiz-translation'
  );
});

describe('QuizEditorModal Languages tab', () => {
  it('counts unsaved translation edits as unsaved changes', () => {
    translationsApi.hasUnsavedChanges = true;
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={vi.fn()} />
    );
    expect(screen.getByTestId('editor-workspace').dataset.dirty).toBe('true');
  });

  it('saves translations before the quiz on every write', async () => {
    const onSave = vi.fn(() => Promise.resolve());
    const onClose = vi.fn();
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={onClose} onSave={onSave} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'workspace-save' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(translationsApi.saveAll).toHaveBeenCalledTimes(1);
    expect(translationsApi.saveAll.mock.invocationCallOrder[0]).toBeLessThan(
      onSave.mock.invocationCallOrder[0]
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('writes nothing and reports the failure when translations fail to save', async () => {
    translationsApi.saveAll.mockImplementation(() =>
      Promise.reject(new Error('Drive is unavailable'))
    );
    const onSave = vi.fn(() => Promise.resolve());
    const onClose = vi.fn();
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={onClose} onSave={onSave} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'workspace-save' }));
    await waitFor(() =>
      expect(saveOutcome.error?.message).toBe('Drive is unavailable')
    );
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('saves the quiz but stays open when a translation was held back', async () => {
    translationsApi.saveAll.mockResolvedValue(
      'quizTranslation.editor.fib.blankCount'
    );
    const onSave = vi.fn(() => Promise.resolve());
    const onClose = vi.fn();
    render(
      <QuizEditorModal
        isOpen
        quiz={quiz}
        autosave={false}
        onClose={onClose}
        onSave={onSave}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'workspace-save' }));
    await waitFor(() =>
      expect(saveOutcome.error?.message).toMatch(/same number of blanks/)
    );
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('starts another autosave for each translation edit', () => {
    translationsApi.hasUnsavedChanges = true;
    const editor = () => (
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={vi.fn()} />
    );
    const { rerender } = render(editor());
    const first = saveOutcome.draftToken;
    translationsApi.editCount = 1;
    rerender(editor());
    expect(saveOutcome.draftToken).not.toEqual(first);
  });

  it('starts no autosave when a translation is only opened', () => {
    const editor = () => (
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={vi.fn()} />
    );
    const { rerender } = render(editor());
    const first = saveOutcome.draftToken;
    translationsApi.byLocale = { es: {} };
    rerender(editor());
    expect(saveOutcome.draftToken).toEqual(first);
  });

  it('hides the tab when the feature is not granted', () => {
    canAccessFeature.mockReturnValue(false);
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={vi.fn()} />
    );
    expect(screen.queryByRole('tab', { name: 'Languages' })).toBeNull();
  });

  it('renders its OWN context and detail panes, not the Settings ones', () => {
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={vi.fn()} />
    );
    openTab('Languages');

    const context = screen.getByTestId('context-pane');
    const detail = screen.getByTestId('detail-pane');
    expect(context.textContent).toContain('Pick a language');
    expect(detail.textContent).toContain('No language chosen');
    expect(detail.textContent).not.toContain(
      'Defaults for new sessions and assignments'
    );
  });

  it('disables the tab for a bank-slot quiz (D29)', () => {
    render(
      <QuizEditorModal
        isOpen
        quiz={bankQuiz}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    const tab = screen.getByRole('tab', { name: 'Languages' });
    expect(tab).toHaveProperty('disabled', true);
    openTab('Languages');
    expect(screen.getByTestId('detail-pane').textContent).not.toContain(
      'No language chosen'
    );
  });
});

describe('QuizEditorModal Languages tab — saved sidecars', () => {
  const metadata = {
    id: 'quiz-1',
    title: 'Test quiz',
    driveFileId: 'drive-1',
    questionCount: 1,
    updatedAt: 1,
    translations: {
      es: {
        driveFileId: 'file-es',
        reviewedCount: 1,
        staleCount: 0,
        questionCount: 1,
        sourceHashes: {},
        updatedAt: 1,
      },
    },
  } as unknown as import('@/types').QuizMetadata;

  it('loads the saved sidecar when its language chip is selected', () => {
    render(
      <QuizEditorModal
        isOpen
        quiz={quiz}
        metadata={metadata}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    openTab('Languages');
    fireEvent.click(screen.getByRole('button', { name: /Spanish/ }));
    expect(translationsApi.load).toHaveBeenCalledWith('es');
  });

  it('renders the reviewed count from the loaded sidecar', () => {
    translationsApi.byLocale = {
      es: { reviewedQuestionIds: ['q1'], questions: { q1: { text: 'x' } } },
    };
    render(
      <QuizEditorModal
        isOpen
        quiz={quiz}
        metadata={metadata}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    openTab('Languages');
    expect(screen.getByTestId('context-pane').textContent).toContain(
      '1/1 reviewed'
    );
  });

  it('counts an unloaded locale from the index instead of showing 0', () => {
    translationsApi.needsLoad.mockReturnValue(true);
    render(
      <QuizEditorModal
        isOpen
        quiz={quiz}
        metadata={metadata}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    openTab('Languages');
    expect(screen.getByTestId('context-pane').textContent).toContain(
      '1/1 reviewed'
    );
  });

  it('refuses Generate and explains while the sidecar is unloaded', () => {
    translationsApi.needsLoad.mockReturnValue(true);
    render(
      <QuizEditorModal
        isOpen
        quiz={quiz}
        metadata={metadata}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    openTab('Languages');
    fireEvent.click(screen.getByRole('button', { name: /Spanish/ }));
    const generate = screen.getByRole('button', {
      name: 'Generate translation',
    });
    expect(generate).toHaveProperty('disabled', true);
    expect(screen.getByTestId('context-pane').textContent).toContain(
      'Loading this language'
    );
  });

  it('retries the load when a failed chip is selected again', () => {
    translationsApi.loadFailed = { es: true };
    render(
      <QuizEditorModal
        isOpen
        quiz={quiz}
        metadata={metadata}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    openTab('Languages');
    const chip = screen.getByRole('button', { name: /Spanish/ });
    fireEvent.click(chip);
    fireEvent.click(chip);
    expect(translationsApi.load.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('shows the load error text', () => {
    translationsApi.error = 'Drive is unavailable';
    render(
      <QuizEditorModal
        isOpen
        quiz={quiz}
        metadata={metadata}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    openTab('Languages');
    fireEvent.click(screen.getByRole('button', { name: /Spanish/ }));
    expect(screen.getByTestId('context-pane').textContent).toContain(
      'Drive is unavailable'
    );
  });
});
