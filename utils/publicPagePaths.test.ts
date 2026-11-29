import { describe, expect, it } from 'vitest';
import {
  activityWallGalleryShareId,
  flashcardAssignmentId,
  publicFlashcardsShareId,
  writingSessionId,
} from '@/utils/publicPagePaths';

describe('public page paths', () => {
  it('decodes the id segment', () => {
    expect(activityWallGalleryShareId('/activity-wall/gallery/a%20b')).toBe(
      'a b'
    );
    expect(flashcardAssignmentId('/flashcards/a/x%2Dy')).toBe('x-y');
    expect(publicFlashcardsShareId('/flashcards/set%201/')).toBe('set 1');
    expect(writingSessionId('/writing/s%201/extra')).toBe('s 1');
  });

  it('gives no id for a malformed % instead of throwing', () => {
    expect(activityWallGalleryShareId('/activity-wall/gallery/%E0%A4%A')).toBe(
      null
    );
    expect(flashcardAssignmentId('/flashcards/a/100%')).toBe(null);
    expect(publicFlashcardsShareId('/flashcards/%')).toBe(null);
    expect(writingSessionId('/writing/%zz')).toBe('');
  });

  it('gives no id for other paths', () => {
    expect(activityWallGalleryShareId('/other')).toBe(null);
    expect(flashcardAssignmentId('/flashcards/a/')).toBe(null);
    expect(publicFlashcardsShareId('/flashcards/a/b')).toBe(null);
    expect(writingSessionId('/writing/')).toBe('');
  });
});
