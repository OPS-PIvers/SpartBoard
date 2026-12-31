import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TextPiece } from '@/functions/src/shared/sketch/types';
import { textContent } from './pieceStyle';

const piece = (text: string, runs?: TextPiece['runs']): TextPiece => ({
  id: 'p',
  frameId: 'f',
  parentId: null,
  order: 0,
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  kind: 'text',
  text,
  copy: { source: 'new' },
  ...(runs ? { runs } : {}),
});

describe('textContent', () => {
  it('draws each run in its own look', () => {
    const html = renderToStaticMarkup(
      <p>
        {textContent(
          piece('We value skill.', [
            { text: 'We value ' },
            { text: 'skill', style: { weight: 'font-black' } },
            { text: '.' },
          ])
        )}
      </p>
    );
    expect(html).toBe('<p>We value <span class="font-black">skill</span>.</p>');
  });

  it('falls back to the plain text once it was edited', () => {
    const html = renderToStaticMarkup(
      <p>{textContent(piece('New words', [{ text: 'Old words' }]))}</p>
    );
    expect(html).toBe('<p>New words</p>');
  });
});
