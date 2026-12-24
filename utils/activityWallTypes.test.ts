import { describe, expect, it } from 'vitest';
import { isPhotoWall, teacherPostTypes, wallTypeOn } from './activityWallTypes';

const videoOnly = {
  text: false,
  photo: false,
  link: false,
  file: false,
  video: true,
};

describe('activityWallTypes', () => {
  it('treats a missing text key as on and missing media as off', () => {
    expect(wallTypeOn(undefined, 'text')).toBe(true);
    expect(wallTypeOn(undefined, 'photo')).toBe(false);
    expect(wallTypeOn(videoOnly, 'text')).toBe(false);
  });

  it('gives the owner text plus the wall media types', () => {
    expect(teacherPostTypes({ allowedTypes: videoOnly }, false)).toEqual({
      ...videoOnly,
      text: true,
    });
  });

  it('gives a co-teacher text and links only', () => {
    expect(
      teacherPostTypes({ allowedTypes: { ...videoOnly, link: true } }, true)
    ).toEqual({
      text: true,
      photo: false,
      file: false,
      video: false,
      link: true,
    });
  });
});

describe('isPhotoWall', () => {
  it('falls back to mode on a wall saved without a layout', () => {
    expect(isPhotoWall({ mode: 'photo' })).toBe(true);
    expect(isPhotoWall({ mode: 'text' })).toBe(false);
  });

  it('reads the layout on a wall saved without a mode', () => {
    expect(isPhotoWall({ layout: 'columns' })).toBe(true);
    expect(isPhotoWall({ layout: 'wordcloud' })).toBe(false);
  });

  it('prefers the layout when both are saved', () => {
    expect(isPhotoWall({ layout: 'wordcloud', mode: 'photo' })).toBe(false);
    expect(isPhotoWall({ layout: 'wall', mode: 'text' })).toBe(true);
  });
});
