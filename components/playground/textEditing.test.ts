import { describe, expect, it } from 'vitest';
import { isOneLineText, typedText, wordBounds } from './textEditing';

describe('wordBounds', () => {
  it('spans the word around the caret', () => {
    const text = 'Intentional student-only skill';
    expect(wordBounds(text, 14)).toEqual([12, 24]);
    expect(text.slice(...wordBounds(text, 0))).toBe('Intentional');
    expect(text.slice(...wordBounds(text, text.length))).toBe('skill');
  });

  it('keeps apostrophes and accented letters in the word', () => {
    expect('l’élève sait'.slice(...wordBounds('l’élève sait', 3))).toBe(
      'l’élève'
    );
  });

  it('is empty between words', () => {
    expect(wordBounds('a  b', 2)).toEqual([2, 2]);
  });
});

describe('typedText', () => {
  it('drops the line break a browser adds after a trailing newline', () => {
    const el = document.createElement('div');
    el.append('Line one\n', document.createElement('br'));
    Object.defineProperty(el, 'innerText', { value: 'Line one\n\n' });
    expect(typedText(el)).toBe('Line one\n');
  });

  it('keeps the words as typed otherwise', () => {
    const el = document.createElement('div');
    el.textContent = 'Two\nlines';
    expect(typedText(el)).toBe('Two\nlines');
  });
});

describe('isOneLineText', () => {
  it('knows which wraps keep text on one line', () => {
    expect(isOneLineText('whitespace-nowrap')).toBe(true);
    expect(isOneLineText('whitespace-pre')).toBe(true);
    expect(isOneLineText('truncate')).toBe(true);
    expect(isOneLineText('whitespace-pre-wrap')).toBe(false);
    expect(isOneLineText('whitespace-pre-line')).toBe(false);
    expect(isOneLineText(undefined)).toBe(false);
  });
});
