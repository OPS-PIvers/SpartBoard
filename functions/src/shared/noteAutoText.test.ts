import { describe, expect, it } from 'vitest';
import {
  MIN_AUTO_TEXT_PX,
  fitAutoTextSize,
  maxAutoTextSize,
  newNoteUsesAutoText,
} from './noteAutoText';

describe('newNoteUsesAutoText', () => {
  it('starts a plain new note on Auto', () => {
    expect(newNoteUsesAutoText([undefined, {}], { content: 'Hi' })).toBe(true);
  });

  it('ignores a saved default of 18, the size every note starts at', () => {
    expect(newNoteUsesAutoText([{ fontSize: 18 }], undefined)).toBe(true);
  });

  it.each([
    ['a building size', [{ fontSize: 32 }], undefined],
    ['a saved size', [undefined, { textSizePreset: 'large' }], undefined],
    ['a size set for this note', [], { fontSize: 18 }],
    ['a preset set for this note', [], { textSizePreset: 'small' }],
  ])('keeps %s', (_name, defaults, overrides) => {
    expect(newNoteUsesAutoText(defaults, overrides)).toBe(false);
  });
});

describe('fitAutoTextSize', () => {
  const upTo =
    (height: number, width = Infinity) =>
    (size: number) => ({
      fitsHeight: size <= height,
      keepsWordsWhole: size <= width,
    });

  it('uses the largest size that fits', () => {
    expect(fitAutoTextSize(1240, 910, upTo(64))).toBe(64);
  });

  it('stops short text from growing past a share of the box', () => {
    expect(fitAutoTextSize(400, 300, upTo(Infinity))).toBe(60);
    expect(maxAutoTextSize(4000, 3000)).toBe(160);
  });

  it('shrinks so a long word stays whole', () => {
    expect(fitAutoTextSize(1240, 910, upTo(64, 40))).toBe(40);
  });

  it('breaks a web address instead of shrinking the note to fit it', () => {
    expect(fitAutoTextSize(1240, 910, upTo(64, 5))).toBe(24);
  });

  it('measures broken words only once whole words no longer fit', () => {
    const wrapped = (size: number, breakWords: boolean) => ({
      fitsHeight: size <= (breakWords ? 18 : 64),
      keepsWordsWhole: size <= 5,
    });
    expect(fitAutoTextSize(1240, 910, wrapped)).toBe(18);
  });

  it('never goes below the smallest readable size', () => {
    expect(fitAutoTextSize(300, 100, upTo(3))).toBe(MIN_AUTO_TEXT_PX);
  });
});
