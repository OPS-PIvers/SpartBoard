import { describe, it, expect } from 'vitest';
import {
  addAnnotation,
  annotationAt,
  parseAnnotations,
  rangeFromOffsets,
  spansFromRange,
  textOffsetIn,
  type StimulusAnnotation,
} from '@/utils/stimulusAnnotations';

const hl = (
  id: string,
  start: number,
  end: number,
  extra: Partial<StimulusAnnotation> = {}
): StimulusAnnotation => ({
  id,
  stimulusId: 's1',
  part: 'text',
  start,
  end,
  color: 'yellow',
  ...extra,
});

describe('addAnnotation', () => {
  it('keeps highlights that do not overlap', () => {
    const out = addAnnotation([hl('a', 0, 5)], hl('b', 5, 9));
    expect(out.map((a) => [a.id, a.start, a.end])).toEqual([
      ['a', 0, 5],
      ['b', 5, 9],
    ]);
  });

  it('trims an older highlight the new one overlaps', () => {
    const out = addAnnotation([hl('a', 0, 10)], hl('b', 6, 14));
    expect(out.map((a) => [a.id, a.start, a.end])).toEqual([
      ['a', 0, 6],
      ['b', 6, 14],
    ]);
  });

  it('splits an older highlight around a new one inside it, keeping the note once', () => {
    const out = addAnnotation(
      [hl('a', 0, 20, { note: 'keep' })],
      hl('b', 5, 10, { color: 'pink' })
    );
    expect(out.map((a) => [a.id, a.start, a.end, a.note])).toEqual([
      ['a', 0, 5, 'keep'],
      ['a-r', 10, 20, undefined],
      ['b', 5, 10, undefined],
    ]);
  });

  it('moves the note of a covered highlight onto the new one', () => {
    const out = addAnnotation(
      [hl('a', 3, 6, { note: 'mine' })],
      hl('b', 0, 10)
    );
    expect(out).toEqual([hl('b', 0, 10, { note: 'mine' })]);
  });

  it('never touches another passage or page', () => {
    const other = hl('a', 0, 10, { part: 'p2' });
    expect(addAnnotation([other], hl('b', 0, 10))).toContainEqual(other);
  });
});

describe('annotationAt', () => {
  it('finds the newest highlight under an offset', () => {
    const list = [hl('a', 0, 10), hl('b', 4, 8)];
    expect(annotationAt(list, 's1', 'text', 5)?.id).toBe('b');
    expect(annotationAt(list, 's1', 'text', 10)).toBeUndefined();
  });
});

describe('parseAnnotations', () => {
  it('drops malformed entries and clips long notes', () => {
    const out = parseAnnotations([
      hl('a', 0, 4, { note: 'x'.repeat(400) }),
      { ...hl('b', 5, 5) },
      { ...hl('c', 0, 3), color: 'purple' },
      'junk',
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].note).toHaveLength(300);
    expect(parseAnnotations({})).toEqual([]);
  });
});

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('missing');
  return v;
};

describe('DOM offsets', () => {
  const setup = () => {
    document.body.innerHTML =
      '<div data-stimulus-id="s1"><div id="p1" data-annotate-root="p1"><span>Hello </span><span>world</span></div><div id="p2" data-annotate-root="p2"><span>Second page</span></div></div>';
    return {
      host: must(document.querySelector('[data-stimulus-id]')),
      p1: must(document.getElementById('p1')),
      p2: must(document.getElementById('p2')),
    };
  };

  it('round-trips offsets across text nodes', () => {
    const { p1 } = setup();
    const range = must(rangeFromOffsets(p1, 3, 9));
    expect(range.toString()).toBe('lo wor');
    expect(textOffsetIn(p1, range.endContainer, range.endOffset)).toBe(9);
    expect(rangeFromOffsets(p1, 3, 99)).toBeNull();
  });

  it('splits a selection across two pages into one span per page', () => {
    const { host, p1, p2 } = setup();
    const range = document.createRange();
    range.setStart(must(p1.querySelectorAll('span')[1].firstChild), 2);
    range.setEnd(must(p2.querySelector('span')?.firstChild), 6);
    expect(spansFromRange(range, host, 's1')).toEqual([
      { stimulusId: 's1', part: 'p1', start: 8, end: 11 },
      { stimulusId: 's1', part: 'p2', start: 0, end: 6 },
    ]);
  });
});
