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

describe('restore after a removal from elsewhere', () => {
  it('keeps a restored widget once another device removed it', () => {
    let now = 0;
    const ids = new RecentlySavedWidgetIds(() => now);
    ids.begin('b1', ['a', 'w'])();
    ids.forgetRemovedElsewhere('b1', [w('a'), w('w')], [w('a'), w('w')]);
    now = 1_000;
    // Another device removes w; this tab still had it and accepts the snapshot.
    ids.forgetRemovedElsewhere('b1', [w('a')], [w('a'), w('w')]);
    now = 2_000;
    // A restore brings w back with the same id.
    const out = withRecentlyDeletedWidgets(
      [w('a')],
      [w('a'), w('w')],
      [w('a')],
      (id) => ids.has('b1', id)
    );
    expect(out.map((x) => x.id)).toEqual(['a']);
  });

  it('still remembers a widget this tab deleted itself', () => {
    let now = 0;
    const ids = new RecentlySavedWidgetIds(() => now);
    ids.begin('b1', ['a', 'w'])();
    now = 1_000;
    ids.forgetRemovedElsewhere('b1', [w('a')], [w('a')]);
    expect(ids.has('b1', 'w')).toBe(true);
  });

  it('waits for a running save before forgetting', () => {
    const ids = new RecentlySavedWidgetIds(() => 0);
    ids.begin('b1', ['w']);
    ids.forgetRemovedElsewhere('b1', [], [w('w')]);
    expect(ids.has('b1', 'w')).toBe(true);
  });

  it('keeps a just-saved id that an older snapshot lacks before the echo', () => {
    const ids = new RecentlySavedWidgetIds(() => 0);
    ids.begin('b1', ['a', 'w'])();
    ids.forgetRemovedElsewhere('b1', [w('a')], [w('a'), w('w')]);
    expect(ids.has('b1', 'w')).toBe(true);
  });

  it('needs a fresh echo after each save', () => {
    const ids = new RecentlySavedWidgetIds(() => 0);
    ids.begin('b1', ['w'])();
    ids.forgetRemovedElsewhere('b1', [w('w')], [w('w')]);
    ids.begin('b1', ['w'])();
    ids.forgetRemovedElsewhere('b1', [], [w('w')]);
    expect(ids.has('b1', 'w')).toBe(true);
  });
});
