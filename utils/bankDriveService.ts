import type { QuestionBankData, QuizData } from '@/types';
import type { QuizDriveLike } from '@/utils/mockQuizDriveService';

export interface BankDriveLike {
  saveBank(bank: QuestionBankData, existingFileId?: string): Promise<string>;
  loadBank(fileId: string): Promise<QuestionBankData>;
  deleteBankFile(fileId: string): Promise<void>;
}

export class BankDriveService implements BankDriveLike {
  constructor(private readonly drive: QuizDriveLike) {}

  saveBank(bank: QuestionBankData, existingFileId?: string): Promise<string> {
    const payload: QuizData = { ...bank };
    return this.drive.saveQuiz(payload, existingFileId);
  }

  async loadBank(fileId: string): Promise<QuestionBankData> {
    const data = (await this.drive.loadQuiz(fileId)) as QuestionBankData;
    return { ...data, questions: data.questions ?? [] };
  }

  deleteBankFile(fileId: string): Promise<void> {
    return this.drive.deleteQuizFile(fileId);
  }
}
