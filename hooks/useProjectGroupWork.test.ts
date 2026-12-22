import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/firebase', () => ({ db: {} }));

import { readableWorkLinks } from './useProjectGroupWork';

const link = {
  id: 'a',
  url: 'https://example.com/doc',
  label: 'Draft',
  stepId: 's1',
  addedByUid: 'u1',
  addedAt: 1,
};

describe('readableWorkLinks', () => {
  it('returns well-formed links unchanged', () => {
    const bare = { id: 'b', url: 'x', addedByUid: 'u1', addedAt: 2 };
    expect(readableWorkLinks([link, bare])).toEqual([link, bare]);
  });

  it('drops entries the page could not show', () => {
    expect(
      readableWorkLinks([null, 'x', 4, {}, { id: 'a' }, { id: 1, url: 'u' }])
    ).toEqual([]);
  });

  it('keeps a link whose label or step is not text, without them', () => {
    expect(readableWorkLinks([{ ...link, label: 5, stepId: {} }])).toEqual([
      { id: 'a', url: link.url, addedByUid: 'u1', addedAt: 1 },
    ]);
  });

  it.each([undefined, null, 'x', { 0: link }])(
    'reads %j as no links',
    (raw) => {
      expect(readableWorkLinks(raw)).toEqual([]);
    }
  );
});
