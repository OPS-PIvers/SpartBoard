import {
  QuizData,
  QuizQuestion,
  QuizTranslation,
  VideoActivityData,
} from '@/types';
import { normalizeQuizData } from '@/utils/quizQuestionNormalize';
import { normalizeQuizTranslation } from '@/utils/quizTranslationNormalize';

const STORAGE_PREFIX = 'mock_quiz_drive';

export interface QuizDriveLike {
  saveQuiz(
    quiz: QuizData | VideoActivityData,
    existingFileId?: string
  ): Promise<string>;
  patchQuiz(quiz: QuizData, fileId: string): Promise<void>;
  loadQuiz(fileId: string): Promise<QuizData>;
  deleteQuizFile(fileId: string): Promise<void>;
  importFromGoogleSheet(
    sheetId: string,
    sheetName?: string
  ): Promise<QuizQuestion[]>;
  createQuizTemplate(): Promise<string>;
  createVideoActivityTemplate(title: string): Promise<string>;
  saveTranslation(
    quizId: string,
    quizTitle: string,
    locale: string,
    payload: QuizTranslation,
    existingFileId?: string
  ): Promise<string>;
  loadTranslation(fileId: string): Promise<QuizTranslation>;
  deleteTranslation(fileId: string): Promise<void>;
}

export class MockQuizDriveService implements QuizDriveLike {
  constructor(private userId: string) {}

  private key(fileId: string): string {
    return `${STORAGE_PREFIX}:${this.userId}:${fileId}`;
  }

  saveQuiz(
    quiz: QuizData | VideoActivityData,
    existingFileId?: string
  ): Promise<string> {
    const fileId = existingFileId ?? `mock-${crypto.randomUUID()}`;
    localStorage.setItem(this.key(fileId), JSON.stringify(quiz));
    return Promise.resolve(fileId);
  }

  patchQuiz(quiz: QuizData, fileId: string): Promise<void> {
    if (!localStorage.getItem(this.key(fileId)))
      return Promise.reject(new Error('Quiz file not found in mock drive'));
    localStorage.setItem(this.key(fileId), JSON.stringify(quiz));
    return Promise.resolve();
  }

  loadQuiz(fileId: string): Promise<QuizData> {
    const raw = localStorage.getItem(this.key(fileId));
    if (!raw)
      return Promise.reject(new Error('Quiz file not found in mock drive'));
    return Promise.resolve(normalizeQuizData(JSON.parse(raw) as QuizData));
  }

  deleteQuizFile(fileId: string): Promise<void> {
    localStorage.removeItem(this.key(fileId));
    return Promise.resolve();
  }

  saveTranslation(
    quizId: string,
    _quizTitle: string,
    locale: string,
    payload: QuizTranslation,
    existingFileId?: string
  ): Promise<string> {
    const fileId = existingFileId ?? `mock-tr-${quizId}-${locale}`;
    localStorage.setItem(this.key(fileId), JSON.stringify(payload));
    return Promise.resolve(fileId);
  }

  loadTranslation(fileId: string): Promise<QuizTranslation> {
    const raw = localStorage.getItem(this.key(fileId));
    if (!raw)
      return Promise.reject(
        new Error('Translation file not found in mock drive')
      );
    return Promise.resolve(normalizeQuizTranslation(JSON.parse(raw)));
  }

  deleteTranslation(fileId: string): Promise<void> {
    localStorage.removeItem(this.key(fileId));
    return Promise.resolve();
  }

  importFromGoogleSheet(): Promise<QuizQuestion[]> {
    return Promise.reject(
      new Error(
        'Google Sheet import is not available in auth-bypass mode. Use CSV import instead.'
      )
    );
  }

  createQuizTemplate(): Promise<string> {
    return Promise.reject(
      new Error(
        'Template creation requires Google Drive. Not available in auth-bypass mode.'
      )
    );
  }

  createVideoActivityTemplate(_title: string): Promise<string> {
    return Promise.reject(
      new Error(
        'Template creation requires Google Drive. Not available in auth-bypass mode.'
      )
    );
  }
}
