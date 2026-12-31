import { describe, expect, it } from 'vitest';
import {
  applyFields,
  defaultWall,
  finalizeWall,
  fullWall,
  sessionMirror,
} from './wallTools';

describe('applyFields text_posts', () => {
  const base = () => defaultWall('w1', 1);

  it('keeps text on when only media types change', () => {
    const wall = applyFields(base(), { post_types: ['video'] });
    expect(wall.allowedTypes).toEqual({
      photo: false,
      link: false,
      file: false,
      video: true,
    });
  });

  it('turns text off for a video-only wall and keeps it off on later edits', () => {
    const wall = applyFields(base(), {
      post_types: ['video'],
      text_posts: false,
    });
    expect(wall.allowedTypes).toMatchObject({ text: false, video: true });
    const edited = applyFields(wall, { post_types: ['video', 'photo'] });
    expect(edited.allowedTypes).toMatchObject({
      text: false,
      video: true,
      photo: true,
    });
  });

  it('keeps photos on when a legacy photo wall turns text off', () => {
    const legacy = { ...base(), mode: 'photo', allowedTypes: undefined };
    const wall = applyFields(legacy, { text_posts: false });
    expect(wall.allowedTypes).toMatchObject({ text: false, photo: true });
  });

  it('refuses a wall with no way to post', () => {
    expect(() => applyFields(base(), { text_posts: false })).toThrow(
      'Turn on at least one post type when text is off.'
    );
  });
});

describe('walls saved with old or new layout fields', () => {
  const bare = () => ({
    id: 'w1',
    title: 'T',
    prompt: '',
    createdAt: 1,
    updatedAt: 1,
  });
  const oldOnly = () => ({
    ...bare(),
    mode: 'photo',
    identificationMode: 'name',
  });
  const newOnly = () => ({
    ...bare(),
    layout: 'columns',
    showNames: true,
    allowedTypes: { photo: false, link: true, file: false, video: false },
  });
  const both = () => ({
    ...newOnly(),
    mode: 'text',
    identificationMode: 'anonymous',
  });

  it('describes an old-only wall from its old fields', () => {
    expect(fullWall(oldOnly())).toMatchObject({
      layout: 'wall',
      post_types: ['text', 'photo'],
      show_names: true,
    });
  });

  it.each([
    ['new fields only', newOnly()],
    ['both', both()],
  ])('describes a wall with %s from the new fields', (_c, wall) => {
    expect(fullWall(wall)).toMatchObject({
      layout: 'columns',
      post_types: ['text', 'link'],
      show_names: true,
    });
    expect(sessionMirror(wall, 'u1', 2)).toMatchObject({
      layout: 'columns',
      showNames: true,
      allowedTypes: { link: true, photo: false },
    });
  });

  it('keeps an old-only word cloud and its names through an edit', () => {
    const wall = finalizeWall(
      { ...oldOnly(), mode: 'text', identificationMode: 'name' },
      2
    );

    expect(wall).toMatchObject({ layout: 'wordcloud', showNames: true });
    expect(wall).not.toHaveProperty('mode');
    expect(wall).not.toHaveProperty('identificationMode');
  });

  it.each([
    ['pin', false],
    ['name-pin', true],
  ])('turns an old %s wall into names shown: %s on an edit', (mode, shown) => {
    const wall = finalizeWall({ ...oldOnly(), identificationMode: mode }, 2);
    expect(wall).toMatchObject({
      layout: 'wall',
      showNames: shown,
      allowedTypes: { photo: true },
    });
    expect(wall).not.toHaveProperty('identificationMode');
  });
});

describe('walls saved with the older single class field', () => {
  const old = () => ({ ...defaultWall('w1', 1), title: 'T', classId: 'c1' });

  it('keeps the class through an edit', () => {
    expect(finalizeWall(old(), 2).classId).toBe('c1');
  });

  it('writes a class list on its session', () => {
    expect(sessionMirror(finalizeWall(old(), 2), 'u1', 2)).toMatchObject({
      classId: 'c1',
      classIds: ['c1'],
    });
  });

  it('drops it when the class list is saved empty', () => {
    expect(finalizeWall({ ...old(), classIds: [] }, 2)).not.toHaveProperty(
      'classId'
    );
  });
});
