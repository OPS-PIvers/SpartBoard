import { describe, expect, it } from 'vitest';
import {
  framesSelection,
  selectedFrameIds,
  selectionFrameId,
} from './selection';

describe('frame selections', () => {
  it('treats one Frame as a plain Frame selection', () => {
    expect(framesSelection([])).toBeNull();
    expect(framesSelection(['a'])).toEqual({ kind: 'frame', id: 'a' });
    expect(framesSelection(['a', 'b'])).toEqual({
      kind: 'frames',
      ids: ['a', 'b'],
    });
  });

  it('lists the Frames a selection holds whole', () => {
    expect(selectedFrameIds({ kind: 'frame', id: 'a' })).toEqual(['a']);
    expect(selectedFrameIds({ kind: 'frames', ids: ['a', 'b'] })).toEqual([
      'a',
      'b',
    ]);
    expect(
      selectedFrameIds({ kind: 'pieces', frameId: 'a', ids: ['p'] })
    ).toEqual([]);
    expect(selectedFrameIds(null)).toEqual([]);
  });
});

describe('paste target Frame', () => {
  it('pastes into the selected Frame or the Frame of the selected layers', () => {
    expect(selectionFrameId({ kind: 'frame', id: 'a' })).toBe('a');
    expect(selectionFrameId({ kind: 'pieces', frameId: 'b', ids: ['x'] })).toBe(
      'b'
    );
    expect(selectionFrameId({ kind: 'frames', ids: ['a', 'b'] })).toBeNull();
    expect(selectionFrameId(null)).toBeNull();
  });
});
