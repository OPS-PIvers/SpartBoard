import { describe, expect, it } from 'vitest';
import { newNoteText, withoutNoteSize } from './newNoteText';

describe('newNoteText', () => {
  it('puts a new note on Auto and keeps its words', () => {
    expect(newNoteText(true, [{}, undefined], { content: 'Hi' })).toEqual({
      content: 'Hi',
      textSizePreset: 'auto',
    });
  });

  it('changes nothing while the feature is off', () => {
    const overrides = { content: 'Hi' };
    expect(newNoteText(false, [], overrides)).toBe(overrides);
  });

  it('keeps the size of a note copied from another board', () => {
    const copied = { content: 'Hi', fontSize: 18 };
    expect(newNoteText(true, [], copied)).toBe(copied);
  });

  it('drops a size guessed by AI so the note can start on Auto', () => {
    expect(withoutNoteSize(true, { content: 'Hi', fontSize: 32 })).toEqual({
      content: 'Hi',
    });
  });
});
