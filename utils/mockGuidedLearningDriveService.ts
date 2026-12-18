import { GuidedLearningSet } from '@/types';

const STORAGE_PREFIX = 'mock_gl_drive';

export interface GuidedLearningDriveLike {
  saveSet(set: GuidedLearningSet, existingFileId?: string): Promise<string>;
  loadSet(driveFileId: string): Promise<GuidedLearningSet>;
  deleteSetFile(driveFileId: string): Promise<void>;
  deleteSlideFile(driveFileId: string): Promise<void>;
}

export class MockGuidedLearningDriveService implements GuidedLearningDriveLike {
  constructor(private userId: string) {}

  private key(fileId: string): string {
    return `${STORAGE_PREFIX}:${this.userId}:${fileId}`;
  }

  saveSet(set: GuidedLearningSet, existingFileId?: string): Promise<string> {
    const fileId = existingFileId ?? `mock-${crypto.randomUUID()}`;
    localStorage.setItem(this.key(fileId), JSON.stringify(set));
    return Promise.resolve(fileId);
  }

  loadSet(driveFileId: string): Promise<GuidedLearningSet> {
    const raw = localStorage.getItem(this.key(driveFileId));
    if (!raw)
      return Promise.reject(
        new Error('Guided Learning set not found in mock drive')
      );
    return Promise.resolve(JSON.parse(raw) as GuidedLearningSet);
  }

  deleteSetFile(driveFileId: string): Promise<void> {
    localStorage.removeItem(this.key(driveFileId));
    return Promise.resolve();
  }

  deleteSlideFile(): Promise<void> {
    return Promise.resolve();
  }
}
