import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseTourAnchorRef, tourAnchorRef } from '@/config/tourAnchors';
import {
  accessibleName,
  findTourAnchor,
  findTourAnchors,
  followPickedRow,
  isAnchorVisible,
  notePickedRow,
  pickedRowRef,
  roleOf,
  rowKeyOf,
} from './resolveTourAnchor';
import {
  claimTourWidgets,
  missingSetupWidgets,
  tourStepsOf,
  tourWidgetIds,
} from './tourSession';
import type { GuidedLearningSet, WidgetType } from '@/types';

const mount = (html: string) => {
  document.body.innerHTML = html;
};

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const size = this.hasAttribute('data-zero') ? 0 : 20;
      return new DOMRect(0, 0, size, size);
    }
  );
  Object.defineProperty(Element.prototype, 'checkVisibility', {
    configurable: true,
    value(this: Element) {
      return !this.closest('[data-invisible]');
    },
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  delete (Element.prototype as Partial<Element>).checkVisibility;
});

describe('tour anchor refs', () => {
  it('round-trips per-type refs', () => {
    expect(tourAnchorRef('dock.item', 'dice')).toBe('dock.item:dice');
    expect(parseTourAnchorRef('dock.item:dice')).toEqual({
      id: 'dock.item',
      widgetType: 'dice',
    });
    expect(parseTourAnchorRef('sidebar.boards')).toEqual({
      id: 'sidebar.boards',
    });
  });

  it('round-trips per-field refs', () => {
    expect(tourAnchorRef('settings.field', 'poll', 'question')).toBe(
      'settings.field:poll#question'
    );
    expect(parseTourAnchorRef('settings.field:poll#question')).toEqual({
      id: 'settings.field',
      widgetType: 'poll',
      fieldKey: 'question',
    });
  });
});

describe('findTourAnchor', () => {
  it('skips the tag lookup for an empty anchor', () => {
    mount('<button data-tour="">Blank</button><button>Menu</button>');
    expect(
      findTourAnchor({ anchor: '', fallback: { role: 'button', name: 'Menu' } })
        ?.textContent
    ).toBe('Menu');
  });

  it('finds a tagged element', () => {
    mount('<button data-tour="sidebar.boards">Boards</button>');
    expect(findTourAnchor({ anchor: 'sidebar.boards' })?.textContent).toBe(
      'Boards'
    );
  });

  it('prefers the scoped widget and otherwise takes the first', () => {
    mount(`
      <button data-tour="widget.close" data-tour-widget="a">A</button>
      <button data-tour="widget.close" data-tour-widget="b">B</button>`);
    expect(
      findTourAnchor({ anchor: 'widget.close' }, { widgetIds: ['b'] })
        ?.textContent
    ).toBe('B');
    expect(findTourAnchor({ anchor: 'widget.close' })?.textContent).toBe('A');
    expect(
      findTourAnchor({ anchor: 'widget.close' }, { widgetIds: ['z'] })
        ?.textContent
    ).toBe('A');
  });

  it('matches a per-type ref on its widget type', () => {
    mount(`
      <button data-tour="dock.item" data-tour-widget-type="clock">Clock</button>
      <button data-tour="dock.item" data-tour-widget-type="dice">Dice</button>`);
    expect(findTourAnchor({ anchor: 'dock.item:dice' })?.textContent).toBe(
      'Dice'
    );
    expect(findTourAnchor({ anchor: 'dock.item:poll' })).toBeNull();
  });

  it('matches a per-field ref on widget type and field key', () => {
    mount(`
      <div data-tour="settings.field" data-tour-widget-type="poll" data-tour-field="question">Q</div>
      <div data-tour="settings.field" data-tour-widget-type="poll" data-tour-field="options">O</div>`);
    expect(
      findTourAnchor({ anchor: 'settings.field:poll#question' })?.textContent
    ).toBe('Q');
    expect(
      findTourAnchor({ anchor: 'settings.field:poll#missing' })
    ).toBeNull();
  });

  it('combines widget-id scoping with a per-field ref', () => {
    mount(`
      <button data-tour="scoreboard.add-point" data-tour-widget-type="scoreboard" data-tour-field="team-1" data-tour-widget="a">A1</button>
      <button data-tour="scoreboard.add-point" data-tour-widget-type="scoreboard" data-tour-field="team-1" data-tour-widget="b">B1</button>`);
    expect(
      findTourAnchor(
        { anchor: 'scoreboard.add-point:scoreboard#team-1' },
        { widgetIds: ['b'] }
      )?.textContent
    ).toBe('B1');
    expect(
      findTourAnchor({ anchor: 'scoreboard.add-point:scoreboard#team-1' })
        ?.textContent
    ).toBe('A1');
  });

  it('skips anything inside data-tour-ignore', () => {
    mount(`
      <div data-tour-ignore><button data-tour="sidebar.boards">Copy</button></div>
      <button data-tour="sidebar.boards">Real</button>`);
    expect(findTourAnchor({ anchor: 'sidebar.boards' })?.textContent).toBe(
      'Real'
    );
  });

  it('skips zero-size and hidden matches so they read as missing', () => {
    mount(`
      <button data-tour="sidebar.boards" data-zero>Collapsed</button>
      <div data-invisible><button data-tour="sidebar.boards">Hidden</button></div>`);
    expect(findTourAnchor({ anchor: 'sidebar.boards' })).toBeNull();
    mount(`
      <button data-tour="sidebar.boards" data-zero>Collapsed</button>
      <button data-tour="sidebar.boards">Shown</button>`);
    expect(findTourAnchor({ anchor: 'sidebar.boards' })?.textContent).toBe(
      'Shown'
    );
  });

  it('applies the same visibility rule to the role fallback', () => {
    mount(
      `<div data-invisible><button aria-label="Save board">x</button></div>`
    );
    expect(
      findTourAnchor({
        anchor: 'board-actions.missing',
        fallback: { role: 'button', name: 'save board' },
      })
    ).toBeNull();
  });

  it('treats a missing checkVisibility as visible', () => {
    delete (Element.prototype as Partial<Element>).checkVisibility;
    mount('<button id="b">B</button>');
    expect(isAnchorVisible(document.getElementById('b') as Element)).toBe(true);
  });

  it('falls back to role and accessible name', () => {
    mount(`
      <div data-tour-ignore><button aria-label="Save board">x</button></div>
      <a href="#">Save board</a>
      <button aria-label="  Save   Board ">y</button>`);
    const el = findTourAnchor({
      anchor: 'board-actions.missing',
      fallback: { role: 'button', name: 'save board' },
    });
    expect(el?.textContent).toBe('y');
    expect(findTourAnchor({ anchor: 'board-actions.missing' })).toBeNull();
  });
});

describe('roleOf and accessibleName', () => {
  it('reads implicit roles and names', () => {
    mount(`
      <input id="c" type="checkbox" title="Pin" />
      <input id="s" placeholder="Find a setting" />
      <span id="lbl">Close menu</span>
      <div id="d" role="tab button" aria-labelledby="lbl"></div>`);
    const c = document.getElementById('c') as Element;
    const s = document.getElementById('s') as Element;
    const d = document.getElementById('d') as Element;
    expect([roleOf(c), accessibleName(c)]).toEqual(['checkbox', 'pin']);
    expect([roleOf(s), accessibleName(s)]).toEqual([
      'textbox',
      'find a setting',
    ]);
    expect([roleOf(d), accessibleName(d)]).toEqual(['tab', 'close menu']);
  });
});

describe('tour session helpers', () => {
  const set = {
    steps: [
      { id: 'a' },
      { id: 'b', tour: { anchor: 'sidebar.boards', action: 'click' } },
    ],
    tourSetup: { widgets: ['dice', 'clock', 'dice'] },
  } as unknown as GuidedLearningSet;

  it('keeps only tour steps', () => {
    expect(tourStepsOf(set).map((s) => s.id)).toEqual(['b']);
  });

  it('lists each missing setup widget once', () => {
    expect(missingSetupWidgets(set, [{ type: 'clock' }])).toEqual(['dice']);
    expect(missingSetupWidgets({}, [])).toEqual([]);
  });

  it('claims only the widget the tour added, never a same-type one added later', () => {
    const before = new Set(['old']);
    const board = [
      { id: 'old', type: 'dice' as WidgetType },
      { id: 'tour', type: 'dice' as WidgetType },
      { id: 'other', type: 'poll' as WidgetType },
    ];
    const claims = claimTourWidgets(board, before, ['dice']);
    expect(claims).toEqual({ dice: 'tour' });
    const later = [...board, { id: 'teacher', type: 'dice' as WidgetType }];
    const again = claimTourWidgets(later, before, ['dice'], claims);
    expect(again).toBe(claims);
    expect(tourWidgetIds(later, again)).toEqual(['tour']);
  });

  it('does not reclaim a type after the tour widget is closed', () => {
    const before = new Set<string>();
    const claims = claimTourWidgets([{ id: 'tour', type: 'dice' }], before, [
      'dice',
    ]);
    const replaced = [{ id: 'teacher', type: 'dice' as WidgetType }];
    const again = claimTourWidgets(replaced, before, ['dice'], claims);
    expect(tourWidgetIds(replaced, again)).toEqual([]);
  });
});

describe('wildcard row refs', () => {
  const rows = (id: string, type: string, n: number) =>
    Array.from(
      { length: n },
      (_, i) =>
        `<button data-tour="${id}" data-tour-widget-type="${type}" data-tour-field="row-${i + 1}">${i + 1}</button>`
    ).join('');

  it('matches every row, and the first one alone for a single find', () => {
    mount(rows('plcs.open-plc', 'plcs', 3));
    const all = findTourAnchors({ anchor: 'plcs.open-plc:plcs#row-*' });
    expect(all.map((el) => el.dataset.tourField)).toEqual([
      'row-1',
      'row-2',
      'row-3',
    ]);
    expect(
      findTourAnchor({ anchor: 'plcs.open-plc:plcs#row-*' })?.dataset.tourField
    ).toBe('row-1');
  });

  it('matches rows keyed by item id', () => {
    mount(
      '<button data-tour="plc-assessments.assign" data-tour-widget-type="plc" data-tour-field="a1"></button><button data-tour="plc-assessments.assign" data-tour-widget-type="plc" data-tour-field="b2"></button>'
    );
    expect(
      findTourAnchors({ anchor: 'plc-assessments.assign:plc#row-*' })
    ).toHaveLength(2);
  });

  const keyed = (id: string, keys: string[]) =>
    keys
      .map(
        (k) =>
          `<button data-tour="${id}" data-tour-widget-type="plc" data-tour-field="${k}"></button>`
      )
      .join('');

  it('reads row-N as the Nth on the page when rows are keyed by record', () => {
    mount(keyed('plc-assessments.assign', ['a1', 'b2', 'c3']));
    expect(
      findTourAnchor({ anchor: 'plc-assessments.assign:plc#row-2' })?.dataset
        .tourField
    ).toBe('b2');
    expect(
      findTourAnchor({ anchor: 'plc-assessments.assign:plc#row-4' })
    ).toBeNull();
    const second = document.querySelectorAll('button')[1];
    expect(pickedRowRef('plc-assessments.assign:plc#row-*', second)).toBe(
      'plc-assessments.assign:plc#row-2'
    );
  });

  it('follows the picked record, not its position, onto another control in the row', () => {
    mount(
      keyed('plc-assessments.assign', ['a1', 'b2', 'c3']) +
        keyed('plc-assessments.status', ['c3', 'b2']) +
        keyed('plc-assessments.menu', ['a1', 'c3'])
    );
    const picks: Record<string, string> = {};
    notePickedRow(
      picks,
      'plc-assessments.assign:plc#row-*',
      document.querySelectorAll('button')[1]
    );
    expect(
      findTourAnchor({ anchor: 'plc-assessments.status:plc#row-1' }, { picks })
        ?.dataset.tourField
    ).toBe('b2');
    expect(
      findTourAnchor({ anchor: 'plc-assessments.menu:plc#row-1' }, { picks })
    ).toBeNull();
  });

  it('counts rows inside each widget, so a bound widget finds its own row', () => {
    const inWidget = (widget: string, keys: string[]) =>
      `<div data-tour-widget="${widget}">${keyed('plc-assessments.assign', keys)}</div>`;
    mount(inWidget('w1', ['a1', 'b2']) + inWidget('w2', ['c3', 'd4']));
    expect(
      findTourAnchor(
        { anchor: 'plc-assessments.assign:plc#row-2', slot: 0 },
        { slots: { 0: 'w2' } }
      )?.dataset.tourField
    ).toBe('d4');
    const d4 = document.querySelectorAll('button')[3];
    expect(pickedRowRef('plc-assessments.assign:plc#row-*', d4)).toBe(
      'plc-assessments.assign:plc#row-2'
    );
  });

  it('lands a later unbound step in the widget the row was picked in', () => {
    const inWidget = (widget: string, html: string) =>
      `<div data-tour-widget="${widget}">${html}</div>`;
    mount(
      inWidget('w1', keyed('plc-assessments.assign', ['a1', 'b2'])) +
        inWidget(
          'w2',
          keyed('plc-assessments.assign', ['c3', 'd4']) +
            keyed('plc-assessments.status', ['d4', 'c3'])
        )
    );
    const picks: Record<string, string> = {};
    notePickedRow(
      picks,
      'plc-assessments.assign:plc#row-*',
      document.querySelectorAll('button')[3]
    );
    expect(
      findTourAnchor({ anchor: 'plc-assessments.assign:plc' }, { picks })
        ?.dataset.tourField
    ).toBe('d4');
    expect(
      findTourAnchors({ anchor: 'plc-assessments.status:plc#row-1' }, { picks })
        .length
    ).toBe(1);
    expect(
      findTourAnchor({ anchor: 'plc-assessments.status:plc#row-1' }, { picks })
        ?.dataset.tourField
    ).toBe('d4');
  });

  it('keeps the newest pick when an older pick on the list shares its row number', () => {
    mount(
      keyed('plc-assessments.menu', ['a1', 'b2']) +
        keyed('plc-assessments.assign', ['b2'])
    );
    const buttons = document.querySelectorAll('button');
    const picks: Record<string, string> = {};
    notePickedRow(picks, 'plc-assessments.menu:plc#row-*', buttons[0]);
    notePickedRow(picks, 'plc-assessments.assign:plc#row-*', buttons[2]);
    expect(
      findTourAnchor({ anchor: 'plc-assessments.assign:plc' }, { picks })
        ?.dataset.tourField
    ).toBe('b2');
  });

  it('finds nothing in an empty list', () => {
    mount('<div></div>');
    expect(findTourAnchors({ anchor: 'plcs.open-plc:plcs#row-*' })).toEqual([]);
    expect(findTourAnchor({ anchor: 'plcs.open-plc:plcs#row-*' })).toBeNull();
  });

  it('never widens a destructive anchor or one that is not a list', () => {
    mount(rows('plcs.delete-plc', 'plcs', 2) + rows('dock.item', 'clock', 2));
    expect(findTourAnchors({ anchor: 'plcs.delete-plc:plcs#row-*' })).toEqual(
      []
    );
    expect(findTourAnchors({ anchor: 'dock.item:clock#row-*' })).toEqual([]);
  });

  it.each([
    ['assign-mods.student-version', 'assign'],
    ['web-tours.edit', 'web-tours'],
    ['web-tours.copy-link', 'web-tours'],
    ['admin.announcements.poll-results', 'admin'],
    ['admin.announcements.delete', 'admin'],
    ['admin.links.edit', 'admin'],
    ['admin-plc.recovery-reassign', 'plc'],
  ])('finds a %s row keyed by record from its listed position', (id, type) => {
    mount(
      ['a1', 'b2']
        .map(
          (key) =>
            `<button data-tour="${id}" data-tour-widget-type="${type}" data-tour-field="${key}">x</button>`
        )
        .join('')
    );
    expect(
      findTourAnchor({ anchor: `${id}:${type}#row-1` })?.dataset.tourField
    ).toBe('a1');
    const saved = findTourAnchor({ anchor: `${id}:${type}#b2` });
    expect(saved?.dataset.tourField).toBe('b2');
    expect(rowKeyOf(saved as Element)).toBe('row-2');
  });

  it('records the picked row and replays it for a keyless route entry', () => {
    mount(rows('plcs.open-plc', 'plcs', 3));
    const third = document.querySelectorAll('button')[2];
    const picked = pickedRowRef('plcs.open-plc:plcs#row-*', third);
    expect(picked).toBe('plcs.open-plc:plcs#row-3');
    expect(pickedRowRef('plcs.open-plc:plcs#row-2', third)).toBeNull();
    const picks = { 'plcs.open-plc:plcs': picked as string };
    expect(
      findTourAnchor({ anchor: 'plcs.open-plc:plcs' }, { picks })?.dataset
        .tourField
    ).toBe('row-3');
    expect(
      findTourAnchor({ anchor: 'plcs.open-plc:plcs' })?.dataset.tourField
    ).toBe('row-1');
  });

  it('replays the pick for a route entry that names a row position or no type', () => {
    mount(rows('library-shell.card-menu', 'quiz', 3));
    const picks = {
      'library-shell.card-menu:quiz': 'library-shell.card-menu:quiz#row-3',
    };
    for (const anchor of [
      'library-shell.card-menu:quiz#row-1',
      'library-shell.card-menu',
    ])
      expect(
        findTourAnchor({ anchor }, { picks })?.dataset.tourField,
        anchor
      ).toBe('row-3');
  });
  it('moves later steps on the same list to the row picked last', () => {
    const picks: Record<string, string> = {};
    mount(rows('library-shell.archive-menu', 'quiz', 4));
    const third = document.querySelectorAll('button')[2];
    expect(
      notePickedRow(picks, 'library-shell.archive-menu:quiz#row-*', third)
    ).toBe(true);
    expect(
      followPickedRow(
        'library-shell.archive-menu-item:quiz#row-1-item-2',
        picks
      )
    ).toBe('library-shell.archive-menu-item:quiz#row-3-item-2');
    expect(
      followPickedRow('library-shell.archive-primary-action:quiz#row-1', picks)
    ).toBe('library-shell.archive-primary-action:quiz#row-3');
    expect(followPickedRow('library-shell.archive-menu:quiz', picks)).toBe(
      'library-shell.archive-menu:quiz#row-3'
    );
    for (const ref of [
      'library-shell.card-menu-item:quiz#row-1-item-2',
      'library-shell.archive-menu-item:mini-app#row-1-item-2',
      'library-shell.archive-menu:quiz#row-*',
      'library-shell.archive-menu-item:quiz#item-2',
    ])
      expect(followPickedRow(ref, picks), ref).toBe(ref);
    const first = document.querySelectorAll('button')[0];
    notePickedRow(
      picks,
      'library-shell.archive-primary-action:quiz#row-*',
      first
    );
    expect(
      followPickedRow(
        'library-shell.archive-menu-item:quiz#row-3-item-2',
        picks
      )
    ).toBe('library-shell.archive-menu-item:quiz#row-1-item-2');
  });

  it('leaves a keyless ref on a control inside a row as written', () => {
    const picks = {
      'library-shell.archive-menu:quiz':
        'library-shell.archive-menu:quiz#row-3',
    };
    expect(followPickedRow('library-shell.archive-menu-item:quiz', picks)).toBe(
      'library-shell.archive-menu-item:quiz'
    );
  });

  it('keeps the step as written when the followed row is not on screen', () => {
    mount(rows('library-shell.card-menu', 'quiz', 2));
    const picks = {
      'library-shell.card-open:quiz': 'library-shell.card-open:quiz#row-5',
    };
    expect(
      findTourAnchor(
        { anchor: 'library-shell.card-menu:quiz#row-2' },
        { picks }
      )?.dataset.tourField
    ).toBe('row-2');
  });

  it('lights every assignment row kebab for a wildcard step', () => {
    mount(rows('library-shell.archive-menu', 'quiz', 3));
    expect(
      findTourAnchors({ anchor: 'library-shell.archive-menu:quiz#row-*' })
    ).toHaveLength(3);
  });
});
