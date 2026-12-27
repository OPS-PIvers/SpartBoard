import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@/i18n';

import { QuizEditorModal, type QuizEditorBankApi } from './QuizEditorModal';
import type { QuestionBankMetadata, QuizData } from '@/types';
import type { PromptAudioTake } from './usePromptAudioRecorder';

const trashFile = vi.fn<(id: string) => Promise<void>>();

vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn(() => ({
    user: { uid: 'uid-test', displayName: 'Test Teacher' },
    canAccessFeature: (id: string) => id === 'quiz-question-audio',
    canAccessQuizMediaResponse: () => false,
  })),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: vi.fn(() => ({
    showAlert: vi.fn(),
    showConfirm: vi.fn().mockResolvedValue(false),
    showPrompt: vi.fn(),
  })),
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: vi.fn(() => ({
    driveService: { trashFile },
    userDomain: undefined,
  })),
}));
vi.mock('@/hooks/useRubrics', () => ({
  useRubrics: () => ({
    rubrics: [],
    loading: false,
    error: null,
    saveRubric: vi.fn().mockResolvedValue(undefined),
    deleteRubric: vi.fn(),
    shareRubric: vi.fn(),
    importSharedRubric: vi.fn(),
  }),
}));
let uploads = 0;
vi.mock('@/utils/driveAssetUpload', () => ({
  uploadDriveAsset: vi.fn(() => {
    uploads += 1;
    return Promise.resolve({ id: `take-${uploads}` });
  }),
}));
let deliverTake: ((take: PromptAudioTake) => void) | null = null;
vi.mock('./usePromptAudioRecorder', () => ({
  usePromptAudioRecorder: (opts: {
    onTake: (take: PromptAudioTake) => void;
  }) => {
    deliverTake = opts.onTake;
    return { phase: 'idle', elapsed: 0, start: vi.fn(), stop: vi.fn() };
  },
}));
vi.mock('@/components/common/EditorWorkspace', () => ({
  EditorWorkspace: ({
    isOpen,
    contextPane,
    detailPane,
    onSave,
  }: {
    isOpen: boolean;
    contextPane: React.ReactNode;
    detailPane: React.ReactNode;
    onSave: () => Promise<void>;
  }) =>
    isOpen ? (
      <div>
        <button
          type="button"
          onClick={() => void onSave().catch(() => undefined)}
        >
          Workspace save
        </button>
        <div>{contextPane}</div>
        <div>{detailPane}</div>
      </div>
    ) : null,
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
      text: 'Name the planet.',
      type: 'MC',
      correctAnswer: 'Mars',
      incorrectAnswers: ['Venus', 'Earth', 'Jupiter'],
      timeLimit: 30,
    },
  ],
  createdAt: 1000,
  updatedAt: 2000,
};

const bankMeta = { id: 'bank-1', title: 'Planets' } as QuestionBankMetadata;

const makeBankApi = () => {
  const appendQuestionsToBank = vi.fn<
    QuizEditorBankApi['appendQuestionsToBank']
  >(() => Promise.resolve(bankMeta));
  const bankApi: QuizEditorBankApi = {
    sources: [
      {
        key: 'bank-1',
        kind: 'personal',
        bankId: 'bank-1',
        title: 'Planets',
        questionCount: 0,
        targetIds: [],
        targetCounts: {},
      },
    ],
    loadBankContent: vi.fn(),
    appendQuestionsToBank,
  };
  return { bankApi, appendQuestionsToBank };
};

const flush = () => act(async () => await new Promise((r) => setTimeout(r)));

const recordTake = async () => {
  await act(async () => {
    deliverTake?.({
      blob: new Blob(['x']),
      mimeType: 'audio/mp4',
      durationSec: 2,
    });
    await Promise.resolve();
  });
  await flush();
};

const removeTake = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Question audio' }));
  const panel = screen.getByRole('dialog', { name: 'Question audio' });
  fireEvent.click(within(panel).getByRole('button', { name: /Remove/ }));
};

const save = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Workspace save' }));
  await flush();
};

beforeEach(() => {
  trashFile.mockReset();
  trashFile.mockResolvedValue(undefined);
  uploads = 0;
  deliverTake = null;
});

describe('QuizEditorModal prompt audio cleanup', () => {
  it('trashes a take removed before any save', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={onSave} />
    );
    await recordTake();
    removeTake();
    await save();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(trashFile.mock.calls).toEqual([['take-1']]);
  });

  it('keeps a take that went to a bank before it was removed', async () => {
    const { bankApi, appendQuestionsToBank } = makeBankApi();
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <QuizEditorModal
        isOpen
        quiz={quiz}
        bankApi={bankApi}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );
    await recordTake();
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Select question 1' })
    );
    fireEvent.click(screen.getByRole('button', { name: /Save to bank…/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save to bank' }));
    await flush();
    expect(appendQuestionsToBank).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(appendQuestionsToBank.mock.calls[0][1])).toContain(
      'take-1'
    );
    removeTake();
    await save();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(trashFile).not.toHaveBeenCalled();
  });

  it('keeps a take once a save carried it, even if that save failed', async () => {
    const onSave = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={onSave} />
    );
    await recordTake();
    await save();
    expect(JSON.stringify(onSave.mock.calls[0][0])).toContain('take-1');
    removeTake();
    await save();
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(trashFile).not.toHaveBeenCalled();
  });
});
