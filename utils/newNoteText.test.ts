import { describe, expect, it } from 'vitest';
import {
  newNoteStyleDefaults,
  newNoteText,
  withoutNoteSize,
} from './newNoteText';
import { computeStyleDefaults } from '@/components/settings/styleDefaults';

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

describe('style defaults of a new note', () => {
  const state = (saved?: object, on = true) => {
    const d = newNoteStyleDefaults(on, { fontSize: 18 }, undefined, saved);
    return computeStyleDefaults(
      { textSizePreset: 'auto' },
      d.widgetDefaults,
      d.buildingConfig,
      d.saved
    );
  };

  it('counts Auto as the default, and Reset keeps it', () => {
    expect(state().differs).toBe(false);
    expect(state().resetPatch.textSizePreset).toBe('auto');
  });

  it('counts a saved size as the default instead', () => {
    const saved = state({ textSizePreset: 'large' });
    expect(saved.differs).toBe(true);
    expect(saved.resetPatch.textSizePreset).toBe('large');
  });

  it('has no Auto default while the feature is off', () => {
    expect(state(undefined, false).resetPatch.textSizePreset).toBe(undefined);
  });
});
