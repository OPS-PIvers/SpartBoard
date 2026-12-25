import { describe, expect, it, vi } from 'vitest';
import { assignmentRowOpen, assignmentRowView } from './assignmentRowOpen';

describe('assignmentRowView', () => {
  it.each([
    ['Quiz live', { live: true }, 'monitor'],
    ['Quiz paused', { live: false }, 'results'],
    ['Quiz on paper', { live: false }, 'results'],
    ['Quiz ended', { live: false }, 'results'],
    ['Quiz view-only share', { live: true, viewOnly: true }, null],
    ['Video Activity live', { live: true }, 'monitor'],
    ['Video Activity ended', { live: false }, 'results'],
    ['Flashcards live', { live: true }, 'monitor'],
    ['Flashcards paused', { live: false }, 'results'],
    ['Writing live', { live: true }, 'monitor'],
    ['Writing paused', { live: false }, 'results'],
    ['Mini App in progress', { live: true }, 'monitor'],
    ['Mini App archived', { live: false }, 'results'],
    ['Mini App view-only', { live: false, viewOnly: true }, null],
  ] as const)('%s opens %s', (_name, state, view) => {
    expect(assignmentRowView(state)).toBe(view);
  });
});

describe('assignmentRowOpen', () => {
  it('returns the handler for the view', () => {
    const monitor = vi.fn();
    const results = vi.fn();
    assignmentRowOpen({ live: true }, { monitor, results })?.();
    assignmentRowOpen({ live: false }, { monitor, results })?.();
    expect(monitor).toHaveBeenCalledTimes(1);
    expect(results).toHaveBeenCalledTimes(1);
  });

  it('leaves the row unclickable when the handler is missing', () => {
    expect(assignmentRowOpen({ live: true }, { results: vi.fn() })).toBe(
      undefined
    );
    expect(assignmentRowOpen({ live: false }, {})).toBe(undefined);
  });

  it('leaves a view-only share unclickable', () => {
    expect(
      assignmentRowOpen(
        { live: true, viewOnly: true },
        { monitor: vi.fn(), results: vi.fn() }
      )
    ).toBe(undefined);
  });
});
