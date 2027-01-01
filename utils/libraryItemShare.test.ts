// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlashcardSet, VideoActivityData } from '@/types';

const addDoc = vi.fn();
const setDoc = vi.fn();
const getDoc = vi.fn();
vi.mock('firebase/firestore', () => ({
  addDoc: (...a: unknown[]): unknown => addDoc(...a) as unknown,
  setDoc: (...a: unknown[]): unknown => setDoc(...a) as unknown,
  getDoc: (...a: unknown[]): unknown => getDoc(...a) as unknown,
  collection: (_db: unknown, ...path: string[]) => path.join('/'),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/sessionDistrict', () => ({
  sessionDistrictStamp: () => Promise.resolve({ orgId: 'orono' }),
}));

import {
  importSharedFlashcardSet,
  importSharedVideoActivity,
  shareFlashcardSet,
  shareVideoActivity,
} from './libraryItemShare';
import { parseLibrarySharePath } from './shareRoutes';

const IMAGE = 'https://lh3.googleusercontent.com/d/abcdefghij1234567890';
const standard = { id: 's1', kind: 'standard' as const, label: '5.1' };
const personal = {
  id: 'p1',
  kind: 'personal' as const,
  ownerId: 'teacher-1',
  label: 'Mine',
};

const published = () => addDoc.mock.calls[0][1] as Record<string, unknown>;
const stored = (data: unknown) =>
  getDoc.mockResolvedValue({ exists: () => true, data: () => data });

beforeEach(() => {
  addDoc.mockReset().mockResolvedValue({ id: 'share-1' });
  setDoc.mockReset().mockResolvedValue(undefined);
  getDoc.mockReset();
});

describe('flashcard set links', () => {
  const set: FlashcardSet = {
    id: 'set-1',
    title: 'Cells',
    description: 'Unit 3',
    termLanguage: 'es-ES',
    definitionLanguage: 'en-US',
    cards: [
      {
        id: 'c1',
        term: 'célula',
        definition: 'cell',
        termImageUrl: IMAGE,
        speak: {
          term: 'célula',
          refs: [{ dialect: 'es-ES', tokens: ['s'], stress: [0] }],
          g2pVersion: '1',
          status: 'ready',
        },
      },
    ],
    folderId: 'folder-1',
    publicShareId: 'public-1',
    plcOrigin: { plcId: 'plc-1', setId: 'x' },
    claudeReviewPendingAt: 4,
    sourceKey: 'source',
    targets: [standard, personal],
    createdAt: 1,
    updatedAt: 2,
  };

  it('publishes only the content a colleague needs', async () => {
    const url = await shareFlashcardSet('teacher-1', set);
    expect(parseLibrarySharePath(new URL(url).pathname)).toEqual({
      kind: 'flashcards',
      shareId: 'share-1',
    });
    expect(addDoc.mock.calls[0][0]).toBe('shared_library_items');
    expect(published()).toEqual({
      library: 'flashcards',
      title: 'Cells',
      content: {
        description: 'Unit 3',
        termLanguage: 'es-ES',
        definitionLanguage: 'en-US',
        cards: set.cards,
        targets: [standard],
      },
      originalAuthor: 'teacher-1',
      sharedAt: expect.any(Number) as number,
      orgId: 'orono',
    });
  });

  it('saves a separate copy that keeps pictures and pronunciation', async () => {
    await shareFlashcardSet('teacher-1', set);
    stored(published());
    const { id, title } = await importSharedFlashcardSet('uid-2', 'share-1');
    const [path, copy] = setDoc.mock.calls[0] as [string, FlashcardSet];
    expect(path).toBe(`users/uid-2/flashcard_sets/${id}`);
    expect(title).toBe('Cells');
    expect(id).not.toBe('set-1');
    expect(copy.cards).toEqual(set.cards);
    expect(copy.folderId).toBeNull();
    expect(copy).not.toHaveProperty('publicShareId');
    expect(copy).not.toHaveProperty('plcOrigin');
  });

  it('refuses a missing link and a link to another library', async () => {
    getDoc.mockResolvedValue({ exists: () => false });
    await expect(importSharedFlashcardSet('uid-2', 'x')).rejects.toThrow(
      'Shared flashcard set not found.'
    );
    stored({ library: 'videoActivity', title: 'A', content: {} });
    await expect(importSharedFlashcardSet('uid-2', 'x')).rejects.toThrow(
      'Shared flashcard set not found.'
    );
    expect(setDoc).not.toHaveBeenCalled();
  });
});

describe('video activity links', () => {
  const activity: VideoActivityData = {
    id: 'va-1',
    title: 'Mitosis',
    youtubeUrl: 'https://youtu.be/abc',
    clip: { start: 5, end: 90 },
    notes: [
      { id: 'n1', timestamp: 20, text: 'Look', imageDriveFileId: 'pic-2' },
    ],
    questions: [
      {
        id: 'q1',
        type: 'MC',
        timestamp: 10,
        timeLimit: 0,
        text: 'What?',
        correctAnswer: 'a',
        incorrectAnswers: ['b'],
        points: 2,
        imageDriveFileId: 'pic-1',
        targets: [standard, personal],
      },
    ],
    createdAt: 1,
    updatedAt: 2,
  };

  it('round trips the activity into a new copy', async () => {
    const url = await shareVideoActivity('teacher-1', activity);
    expect(parseLibrarySharePath(new URL(url).pathname)?.kind).toBe(
      'videoActivityCopy'
    );
    expect(published().content).toEqual({
      youtubeUrl: activity.youtubeUrl,
      clip: activity.clip,
      notes: activity.notes,
      questions: [{ ...activity.questions[0], targets: [standard] }],
    });
    stored(published());
    const saveActivity = vi.fn((a: VideoActivityData) =>
      Promise.resolve({ id: a.id })
    );
    const { id } = await importSharedVideoActivity('share-1', saveActivity);
    const copy = saveActivity.mock.calls[0][0];
    expect(copy.id).toBe(id);
    expect(id).not.toBe('va-1');
    expect(copy).toMatchObject({
      title: 'Mitosis',
      clip: activity.clip,
      notes: activity.notes,
      questions: [{ id: 'q1', imageDriveFileId: 'pic-1', points: 2 }],
    });
  });

  it('refuses an incomplete link', async () => {
    stored({ library: 'videoActivity', title: 'A', content: {} });
    const save = vi.fn();
    await expect(importSharedVideoActivity('x', save)).rejects.toThrow(
      'Shared video activity is incomplete.'
    );
    expect(save).not.toHaveBeenCalled();
  });
});
