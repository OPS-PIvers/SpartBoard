import { describe, expect, it } from 'vitest';
import { shownCourseRows } from './schoologyShownCourseRows';
import type { ToolColumnSectionInfo } from '@/utils/schoologyToolColumns';

const sec = (id: string, needsCategory: boolean): ToolColumnSectionInfo => ({
  contextId: id,
  title: id,
  hasColumn: !needsCategory,
  needsCategory,
  categories: null,
  defaultCategoryId: null,
});

describe('shownCourseRows', () => {
  it('keys rows by shown position when the first course needs no category', () => {
    const rows = shownCourseRows(
      [sec('a', false), sec('b', true), sec('c', true)],
      new Set()
    );
    expect(rows.map((r) => [r.s.contextId, r.courseKey])).toEqual([
      ['b', 'row-1'],
      ['c', 'row-2'],
    ]);
  });

  it('shows a course whose weighting is off', () => {
    const rows = shownCourseRows([sec('a', false)], new Set(['a']));
    expect(rows.map((r) => r.courseKey)).toEqual(['row-1']);
  });
});
