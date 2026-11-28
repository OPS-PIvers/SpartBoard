import { describe, it, expect } from 'vitest';
import type { WidgetData } from '@/types';
import {
  RECENTLY_SAVED_WIDGET_TTL_MS,
  RecentlySavedWidgetIds,
  withRecentlyDeletedWidgets,
} from './recentlySavedWidgetIds';

const w = (id: string) => ({ id }) as WidgetData;

describe('RecentlySavedWidgetIds', () => {
  it('knows an id while its save runs and for a while after it settles', () => {
    let now = 0;
    const ids = new RecentlySavedWidgetIds(() => now);
    const settle = ids.begin('b1', ['x']);
    now = RECENTLY_SAVED_WIDGET_TTL_MS * 5;
    expect(ids.has('b1', 'x')).toBe(true);
    settle();
    expect(ids.has('b1', 'x')).toBe(true);
    expect(ids.has('b2', 'x')).toBe(false);
    now += RECENTLY_SAVED_WIDGET_TTL_MS + 1;
    expect(ids.has('b1', 'x')).toBe(false);
  });

  it('keeps an id while a later save of it is still running', () => {
    let now = 0;
    const ids = new RecentlySavedWidgetIds(() => now);
    const first = ids.begin('b1', ['x']);
    ids.begin('b1', ['x']);
    first();
    now = RECENTLY_SAVED_WIDGET_TTL_MS * 2;
    expect(ids.has('b1', 'x')).toBe(true);
  });
});

describe('withRecentlyDeletedWidgets', () => {
  it('adds only server widgets saved here and gone from both local and saved', () => {
    const out = withRecentlyDeletedWidgets(
      [w('a')],
      [w('a'), w('mine'), w('theirs'), w('kept')],
      [w('a'), w('kept')],
      (id) => id === 'mine' || id === 'kept'
    );
    expect(out.map((x) => x.id)).toEqual(['a', 'mine']);
  });
});
