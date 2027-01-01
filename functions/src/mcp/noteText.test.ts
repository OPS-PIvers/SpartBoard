import { describe, expect, it } from 'vitest';
import { fitProblems } from './boardFit';
import { layoutNote } from './noteText';

const screen = { w: 1920, h: 1080 };
const steps =
  '<h3>Partner debate</h3><ol><li>Read the claim.</li><li>Find two pieces of evidence.</li></ol>';
const box = { x: 0, y: 0, w: 1100, h: 900 };
const note = (config: object, rect = box, type = 'text') =>
  fitProblems({ type, label: 'Text', rect, config }, screen).join(' ');

describe('layoutNote', () => {
  it('reads headings and list items as lines', () => {
    const laid = layoutNote({ content: steps, textSizePreset: 'auto' }, box);
    expect(laid?.lines[0]).toEqual({ text: 'Partner debate', scale: 1.17 });
    expect(laid?.lines.map((l) => l.text).join(' ')).toContain(
      '• Read the claim.'
    );
    expect(laid?.height).toBeLessThanOrEqual(box.h);
  });

  it('makes a short Auto note big and a long one smaller', () => {
    const size = (content: string) =>
      layoutNote({ content, textSizePreset: 'auto' }, box)?.size ?? 0;
    expect(size('Read')).toBeGreaterThan(size('word '.repeat(300)));
  });
});

describe('fitProblems', () => {
  it('has nothing to say about a short Auto note', () => {
    expect(note({ content: steps, textSizePreset: 'auto' })).toBe('');
  });

  it('flags small text in a big box', () => {
    expect(note({ content: 'Read.', fontSize: 18 })).toContain('hard to read');
  });

  it('flags a mostly empty note', () => {
    expect(note({ content: 'Read.', fontSize: 40 })).toContain('mostly empty');
  });

  it('flags an empty note and one with too much text', () => {
    expect(note({ content: '' })).toContain('empty note');
    expect(note({ content: 'word '.repeat(2000), fontSize: 30 })).toContain(
      'scroll'
    );
  });

  it('flags a timer stretched across the top', () => {
    const strip = { x: 0, y: 0, w: 1872, h: 170 };
    expect(note({}, strip, 'time-tool')).toContain('stretched wide');
  });
});
