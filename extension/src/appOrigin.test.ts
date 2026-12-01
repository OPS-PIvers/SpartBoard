import { describe, expect, it } from 'vitest';
import { isBoardTabPath, webToursUrl } from './appOrigin';

describe('webToursUrl', () => {
  it('opens the Web tours page on the given origin', () => {
    expect(webToursUrl(undefined, 'https://dev.example')).toBe(
      'https://dev.example/web-tours'
    );
  });

  it('names the tour to open in the editor', () => {
    expect(webToursUrl('set_1', 'https://dev.example/')).toBe(
      'https://dev.example/web-tours?edit-web-tour=set_1'
    );
  });
});

describe('isBoardTabPath', () => {
  it('counts the board and the pages that sit on top of it', () => {
    for (const p of [
      '/',
      '/plc',
      '/plc/abc/notes',
      '/gradebook',
      '/gradebook/r1/grid',
      '/caseload',
    ])
      expect(isBoardTabPath(p)).toBe(true);
  });

  it('skips tour, student and look-alike pages', () => {
    for (const p of [
      '/web-tours',
      '/join',
      '/quiz/x',
      '/plc-invite/x',
      '/gradebook-dev',
      '/tour/abc',
    ])
      expect(isBoardTabPath(p)).toBe(false);
  });
});
