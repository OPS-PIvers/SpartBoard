import { describe, expect, it } from 'vitest';
import {
  dryRunTour,
  meetsBookends,
  type DryRunStep,
  type DryRunSetup,
} from './tourDryRun';
import { TOUR_ANCHOR_LIST } from './tourAnchorList';

const step = (
  anchor: string,
  action = 'observe',
  extra: Partial<DryRunStep> & { value?: unknown; slot?: number } = {}
): DryRunStep => {
  const { value, slot, ...rest } = extra;
  return {
    id: `s-${anchor}-${action}`,
    label: `Go to ${anchor}`,
    text: 'Do this.',
    tour: {
      anchor,
      action,
      ...(value !== undefined ? { value } : {}),
      ...(slot !== undefined ? { slot } : {}),
    },
    ...rest,
  };
};

const board: DryRunSetup = { widgets: [] };
const messages = (list: { message: string }[]) => list.map((p) => p.message);

describe('dryRunTour', () => {
  it('passes a tour that opens each panel before pointing into it', () => {
    const report = dryRunTour(
      [
        step('board.whole'),
        step('sidebar.open-menu', 'click'),
        step('sidebar.classes', 'click'),
      ],
      board
    );
    expect(report.errors).toEqual([]);
  });

  it('refuses a step whose panel no earlier step opens, naming the path', () => {
    const report = dryRunTour(
      [
        step('board.whole'),
        step('sidebar.classes', 'click'),
        step('board.whole'),
      ],
      board
    );
    expect(messages(report.errors)).toEqual([
      expect.stringContaining('only shows once "sidebar.open-menu" is clicked'),
    ]);
  });

  it('lists a PLC route to the target picker that a tour can copy', () => {
    const routes = TOUR_ANCHOR_LIST.flatMap((entry) =>
      entry.id === 'target-picker.apply' ? (entry.routes ?? []) : []
    );
    const plc = routes.find(
      (r) => r.path?.at(-1) === 'plc-settings.target-picker-open'
    );
    expect(plc?.needs).toEqual(['plc']);

    const report = dryRunTour(
      [
        step('board.whole'),
        ...(plc?.path ?? []).map((anchor) => step(anchor, 'click')),
        step('target-picker.apply', 'click'),
        step('board.whole'),
      ],
      board
    );
    expect(report.errors).toEqual([]);
  });

  it('accepts a second way into a panel', () => {
    const open = [
      step('sidebar.open-menu', 'click'),
      step('sidebar.classes', 'click'),
    ];
    const viaNew = dryRunTour(
      [...open, step('classes.new-class', 'click'), step('roster-editor.save')],
      board
    );
    expect(viaNew.errors).toEqual([]);
    const notOpened = dryRunTour([...open, step('roster-editor.save')], board);
    expect(messages(notOpened.errors)).toEqual([
      expect.stringContaining(
        'only shows once "classes.edit-roster:classes#row-*"'
      ),
    ]);
  });

  it('lets the runner open a drawer the anchor requires', () => {
    const report = dryRunTour(
      [
        step('board.whole'),
        step('settings.field:clock#clockStyle'),
        step('board.whole'),
      ],
      { widgets: ['clock'] }
    );
    expect(report.errors).toEqual([]);
  });

  it('refuses unknown anchors, bare per-type refs and made-up field keys', () => {
    const report = dryRunTour(
      [
        step('nope.button', 'click'),
        step('dock.item', 'click'),
        step('settings.field:clock#notAField'),
      ],
      { widgets: ['clock'] }
    );
    expect(messages(report.errors)).toEqual([
      expect.stringContaining('"nope.button" is not a registered anchor'),
      expect.stringContaining('write "dock.item:<type>"'),
      expect.stringContaining('"clock#notAField" is not a field'),
    ]);
  });

  it('refuses a widget control when the widget is not on the board', () => {
    const report = dryRunTour(
      [
        step('board.whole'),
        step('settings.field:clock#clockStyle'),
        step('board.whole'),
      ],
      board
    );
    expect(messages(report.errors)).toEqual([
      expect.stringContaining(
        'the clock widget, which is not on the board yet'
      ),
    ]);
  });

  it('counts a widget added from the dock earlier in the tour as on the board', () => {
    const report = dryRunTour(
      [
        step('dock.item:clock', 'click'),
        step('settings.field:clock#clockStyle'),
        step('board.whole'),
      ],
      board
    );
    expect(report.errors).toEqual([]);
  });

  it('warns on a slot nothing binds and a type step left to the teacher', () => {
    const report = dryRunTour(
      [
        step('board.whole', 'observe', { slot: 2 }),
        step('sidebar.open-menu', 'type', { value: '' }),
        step('board.whole'),
      ],
      board
    );
    expect(report.errors).toEqual([]);
    expect(messages(report.warnings)).toEqual([
      expect.stringContaining('slot 2 is not a widget'),
      expect.stringContaining('Autopilot hands it to the teacher'),
    ]);
  });

  it('warns that the quiz editor has no Save button', () => {
    const report = dryRunTour([step('editor.save:quiz', 'click')], board);
    expect(messages(report.warnings)).toContainEqual(
      expect.stringContaining('the quiz editor saves as you go')
    );
  });

  it('warns that the video activity editor has no Save button', () => {
    const report = dryRunTour(
      [step('editor.save:video-activity', 'click')],
      board
    );
    expect(messages(report.warnings)).toContainEqual(
      expect.stringContaining('end with editor.close:video-activity')
    );
  });

  it('does not warn on menu positions or Help Center rows', () => {
    const report = dryRunTour(
      [
        step('library-shell.new:quiz', 'click'),
        step('library-shell.new-menu-item:quiz#item-1', 'click'),
        step('board-actions.help', 'click'),
        step('help-center.tab:help#guides', 'click'),
        step('help-center.guides.item:help#row-1', 'click'),
      ],
      { widgets: ['quiz'] }
    );
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it('warns on fallback steps, missing text, list positions and tour length', () => {
    const report = dryRunTour(
      [
        { id: 'a', tour: { anchor: '', action: 'click' } },
        step('library-shell.card-open:quiz#row-1', 'click'),
      ],
      { widgets: ['quiz'] }
    );
    expect(report.errors).toEqual([]);
    expect(messages(report.warnings)).toEqual([
      expect.stringContaining('has no text'),
      expect.stringContaining('English role and name only'),
      expect.stringContaining('points at a position in a list'),
      expect.stringContaining('The tour has 2 steps'),
    ]);
  });

  it('allows list positions in a list an earlier step opened empty', () => {
    const rows = (opener: string) =>
      messages(
        dryRunTour(
          [
            step('sidebar.classes', 'click'),
            step(opener, 'click'),
            step('roster-editor.first-name:roster-editor#row-1', 'type', {
              value: 'Ada',
            }),
          ],
          board
        ).warnings
      ).filter((m) => m.includes('position in a list'));
    expect(rows('classes.new-class')).toEqual([]);
    expect(rows('classes.import-classlink')).toHaveLength(1);
  });

  it('warns that Autopilot leaves a real-account click to the teacher', () => {
    const report = dryRunTour(
      [
        step('board.whole'),
        step('assign-modal.confirm', 'click'),
        step('board.whole'),
      ],
      board
    );
    expect(messages(report.warnings)).toEqual([
      expect.stringContaining("changes the teacher's real account"),
    ]);
  });

  it('refuses a computed key that does not match its pattern, naming the form', () => {
    const quiz = { widgets: ['quiz'] };
    const wrong = dryRunTour(
      [step('quiz-editor.option:quiz#A', 'type', { value: 'Paris' })],
      quiz
    );
    expect(messages(wrong.errors)).toEqual([
      expect.stringContaining(
        '"quiz#A" is not a key of "quiz-editor.option". Keys look like quiz#a for option A'
      ),
    ]);
    const right = dryRunTour(
      [step('quiz-editor.option:quiz#a', 'type', { value: 'Paris' })],
      quiz
    );
    expect(messages(right.errors).join()).not.toContain('is not a key');
  });

  it('refuses select on a cycle button and names the real choice', () => {
    const report = dryRunTour(
      [step('random.mode', 'select', { value: 'groups' })],
      { widgets: ['random'] }
    );
    expect(messages(report.errors)).toEqual([
      expect.stringContaining(
        `moves to the next option on each click, so "select" can't pick one. Point the step at "settings.field:random#mode"`
      ),
    ]);
  });

  it('accepts select on a segmented settings field', () => {
    const report = dryRunTour(
      [step('settings.field:random#mode', 'select', { value: 'groups' })],
      { widgets: ['random'] }
    );
    expect(report.errors).toEqual([]);
  });

  it('refuses select on a number field or a switch', () => {
    const number = dryRunTour(
      [step('settings.field:calendar#daysVisible', 'select', { value: '5' })],
      { widgets: ['calendar'] }
    );
    expect(messages(number.errors)).toEqual([
      expect.stringContaining('is a number field, not a choice'),
    ]);
    const toggle = dryRunTour(
      [step('settings.toggle:random#soundEnabled', 'select', { value: 'on' })],
      { widgets: ['random'] }
    );
    expect(messages(toggle.errors)).toEqual([
      expect.stringContaining('use "toggle"'),
    ]);
  });
});

const say = (text: string, label = 'Open the menu'): DryRunStep => ({
  ...step('board.whole'),
  label,
  text,
});

describe('dryRunTour authoring checks', () => {
  const bookended = [
    step('board.whole'),
    step('sidebar.open-menu', 'click'),
    step('board.whole'),
  ];

  it('reports bookends only when asked, as an error or a warning', () => {
    const open = [step('sidebar.open-menu', 'click'), step('board.whole')];
    const shut = [step('board.whole'), step('sidebar.open-menu', 'click')];
    expect(dryRunTour(open, board).errors).toEqual([]);
    expect(
      messages(dryRunTour(open, board, { bookends: 'error' }).errors)
    ).toEqual([expect.stringContaining('the first step should observe')]);
    expect(
      messages(dryRunTour(shut, board, { bookends: 'warn' }).warnings)
    ).toContainEqual(expect.stringContaining('the last step should be'));
    expect(dryRunTour(bookended, board, { bookends: 'error' }).errors).toEqual(
      []
    );
    expect(meetsBookends(bookended)).toBe(true);
    expect(meetsBookends(open)).toBe(false);
  });

  it('flags voice problems in text and labels', () => {
    const report = dryRunTour(
      [
        say('Click **Assign** — then pick a class.'),
        say('Tip: drag the corner.'),
        say(Array.from({ length: 31 }, () => 'word').join(' ')),
        say('Just click **Assign**.'),
        say('Click it.', 'Open'),
        say('Click it.', 'The settings gear'),
        say('Click it.', 'Open the menu and pick a class'),
        say('Click **Assign**.'),
      ],
      board
    );
    expect(messages(report.warnings)).toEqual([
      expect.stringContaining('em dash'),
      expect.stringContaining('"Tip:" or "Note:"'),
      expect.stringContaining('over 30 words'),
      expect.stringContaining('says "Just"'),
      expect.stringContaining('label is 1 word'),
      expect.stringContaining('label starts with "The"'),
      expect.stringContaining('label is 7 words'),
    ]);
  });

  it('flags a staged widget the Dock also adds, or that no step points at', () => {
    const doubled = dryRunTour(
      [
        step('board.whole'),
        step('dock.item:clock', 'click'),
        step('board.whole'),
      ],
      { widgets: ['clock'] }
    );
    expect(messages(doubled.warnings)).toEqual([
      expect.stringContaining('tour_widgets already stages one'),
    ]);
    const unused = dryRunTour(bookended, { widgets: ['timer'] });
    expect(messages(unused.warnings)).toEqual([
      expect.stringContaining('stages "timer", but no step points at it'),
    ]);
    const lookOnly = dryRunTour([step('board.whole'), step('board.whole')], {
      widgets: ['timer'],
    });
    expect(messages(lookOnly.warnings)).not.toContainEqual(
      expect.stringContaining('no step points at it')
    );
  });

  it('flags a material no step opens', () => {
    const report = dryRunTour(bookended, {
      widgets: [],
      materials: [{ kind: 'quiz', source: 'created', label: 'A quiz' }],
    });
    expect(messages(report.warnings)).toEqual([
      expect.stringContaining('no step opens the quiz'),
    ]);
  });

  it('warns on a step inside a panel an earlier step closed', () => {
    const into = [
      step('dock.open-tools', 'click'),
      step('dock.more-widgets', 'click'),
      step('library.close', 'click'),
    ];
    const closed = dryRunTour([...into, step('library.search')], board);
    expect(closed.errors).toEqual([]);
    expect(messages(closed.warnings)).toEqual([
      expect.stringContaining(
        'is on a panel that steps[2] ("Go to library.close") closed'
      ),
    ]);
    const reopened = dryRunTour(
      [...into, step('dock.more-widgets', 'click'), step('library.search')],
      board
    );
    expect(reopened.warnings).toEqual([]);
  });

  it('closes the sidebar menu and the panels opened from it', () => {
    const report = dryRunTour(
      [
        step('sidebar.open-menu', 'click'),
        step('sidebar.classes', 'click'),
        step('sidebar.close-menu', 'click'),
        step('classes.new-class', 'click'),
      ],
      board
    );
    expect(messages(report.warnings)).toEqual([
      expect.stringContaining('click "sidebar.classes" first'),
    ]);
  });

  it('closes the editor a Close button sits in', () => {
    const report = dryRunTour(
      [
        step('library-shell.new:quiz', 'click'),
        step('library-shell.new-menu-item:quiz#item-1', 'click'),
        step('quiz-editor.add-question:quiz', 'click'),
        step('editor.close:quiz', 'click'),
        step('quiz-editor.add-question:quiz'),
      ],
      {
        widgets: ['quiz'],
        materials: [{ kind: 'quiz', source: 'created', label: 'A quiz' }],
      }
    );
    expect(report.errors).toEqual([]);
    expect(messages(report.warnings)).toEqual([
      expect.stringContaining('closed, and no step after that opens it again'),
    ]);
  });

  it('keeps the editor open when a target picker Apply closes only the picker', () => {
    const report = dryRunTour(
      [
        step('library-shell.new:quiz', 'click'),
        step('library-shell.new-menu-item:quiz#item-1', 'click'),
        step('quiz-editor.add-question:quiz', 'click'),
        step('target-picker.search', 'click'),
        step('target-picker.apply', 'click'),
        step('quiz-editor.add-question:quiz'),
      ],
      {
        widgets: ['quiz'],
        materials: [{ kind: 'quiz', source: 'created', label: 'A quiz' }],
      }
    );
    expect(report.errors).toEqual([]);
    expect(messages(report.warnings)).not.toContainEqual(
      expect.stringContaining('closed')
    );
  });

  it('warns on settings steps on two widgets back to back', () => {
    const report = dryRunTour(
      [
        step('settings.field:clock#clockStyle'),
        step('settings.field:random#mode'),
      ],
      { widgets: ['clock', 'random'] }
    );
    expect(messages(report.warnings)).toContainEqual(
      expect.stringContaining('settings step on a different widget')
    );
    const between = dryRunTour(
      [
        step('settings.field:clock#clockStyle'),
        step('widget.settings-opener:random', 'click'),
        step('settings.field:random#mode'),
      ],
      { widgets: ['clock', 'random'] }
    );
    expect(messages(between.warnings)).not.toContainEqual(
      expect.stringContaining('settings step on a different widget')
    );
  });

  it('refuses a web tour step', () => {
    const report = dryRunTour(
      [
        step('board.whole'),
        {
          id: 'w1',
          label: 'Open grades',
          text: 'Click Grades.',
          web: { urlPattern: 'https://example.org/*', action: 'click' },
        },
      ],
      board
    );
    expect(messages(report.errors).join('\n')).toMatch(/web tour step/);
  });
});

describe('wildcard row refs', () => {
  const plcTour = [
    step('board.whole'),
    step('sidebar.open-menu', 'click'),
    step('sidebar.plcs', 'click'),
    step('plcs.open-plc:plcs#row-*', 'click'),
    step('plc-dashboard.section-tab:plc#assessments', 'click'),
    step('plc-assessments.assign:plc#row-*', 'click'),
    step('board.whole'),
  ];

  it('takes row-* on a list anchor, and its click opens the route for later steps', () => {
    const report = dryRunTour(plcTour, board, { bookends: 'error' });
    expect(report.errors).toEqual([]);
    const warned = messages(report.warnings);
    expect(warned.filter((m) => m.includes('empty list')).length).toBe(2);
    expect(warned.some((m) => m.includes('changes the teacher'))).toBe(true);
    expect(warned.some((m) => m.includes('position in a list'))).toBe(false);
  });

  it('opens the group page from New group as well as Edit', () => {
    const report = dryRunTour(
      [
        step('board.whole'),
        step('sidebar.open-menu', 'click'),
        step('sidebar.classes', 'click'),
        step('classes.edit-roster:classes#row-*', 'click'),
        step('roster-editor.tab:roster-editor#groups', 'click'),
        step('roster-groups.new', 'click'),
        step('roster-groups.name', 'click'),
        step('roster-groups.done', 'click'),
      ],
      board
    );
    expect(messages(report.errors).join('\n')).not.toContain('only shows once');
  });

  it('lets a row-* click open what a route row-N entry opens', () => {
    const report = dryRunTour(
      [
        step('board.whole'),
        step('library-shell.card-open:projects#row-*', 'click'),
        step('projects-editor.description', 'click'),
      ],
      { widgets: ['projects'] }
    );
    expect(messages(report.errors).join('\n')).not.toContain('only shows once');
  });

  it('lets a menu item follow the assignment row the teacher picked', () => {
    const report = dryRunTour(
      [
        step('board.whole'),
        step('library-shell.archive-menu:quiz#row-*', 'click'),
        step('library-shell.archive-menu-item:quiz#row-1-item-2', 'click'),
      ],
      { widgets: ['quiz'] }
    );
    expect(report.errors).toEqual([]);
    const warned = messages(report.warnings);
    expect(warned.some((m) => m.includes('position in a list'))).toBe(false);
    const alone = dryRunTour(
      [
        step('board.whole'),
        step('library-shell.archive-menu-item:quiz#row-1-item-2', 'click'),
      ],
      { widgets: ['quiz'] }
    );
    expect(
      messages(alone.warnings).some((m) => m.includes('position in a list'))
    ).toBe(true);
  });

  it('refuses row-* on an anchor that is not a list', () => {
    const report = dryRunTour(
      [
        step('board.whole'),
        step('sidebar.open-menu', 'click'),
        step('sidebar.plcs', 'click'),
        step('plc-dashboard.section-tab:plc#row-*', 'click'),
      ],
      board
    );
    expect(messages(report.errors).join('\n')).toContain(
      'is not a list of rows'
    );
  });

  it('refuses row-* on a destructive anchor', () => {
    for (const anchor of [
      'plcs.delete-plc:plcs#row-*',
      'plcs.leave-plc:plcs#row-*',
      'plc-assessments.menu-archive:plc#row-*',
    ]) {
      const report = dryRunTour(
        [step('board.whole'), step(anchor, 'click')],
        board
      );
      expect(messages(report.errors).join('\n'), anchor).toContain(
        "can't be undone"
      );
    }
  });
});

describe('library card side menus', () => {
  const tour = (...clicks: string[]) =>
    dryRunTour(
      [
        step('board.whole'),
        ...clicks.map((c) => step(c, 'click')),
        step('board.whole'),
      ],
      { widgets: ['quiz'] }
    );
  const kebab = 'library-shell.card-menu:quiz#row-1';

  const onlyShows = (opener: string): unknown[] => [
    expect.stringContaining(`only shows once "${opener}" is clicked`),
  ];

  it.each([
    ['preview', 'check-answers'],
    ['preview', 'student-view'],
    ['share', 'get-link'],
    ['share', 'share-with-plc'],
  ])('reaches %s then %s only through the parent row', (parent, child) => {
    const opener = `library-shell.card-side-menu:quiz#row-1-item-${parent}`;
    const row = `library-shell.card-side-menu-item:quiz#row-1-item-${parent}.${child}`;
    expect(tour(kebab, opener, row).errors).toEqual([]);
    expect(messages(tour(kebab, row).errors)).toEqual(onlyShows(opener));
  });

  it('accepts the quiz Share row as the way in', () => {
    const report = tour(
      kebab,
      'quiz-library.card-share-menu:quiz',
      'library-shell.card-side-menu-item:quiz#row-1-item-share.get-link'
    );
    expect(report.errors).toEqual([]);
  });

  it('leaves a plain card menu row unchecked, as before', () => {
    expect(
      tour('library-shell.card-menu-item:quiz#row-1-item-edit').errors
    ).toEqual([]);
  });
});

describe('listed route paths', () => {
  const routes = TOUR_ANCHOR_LIST.flatMap((entry) =>
    (entry.routes ?? []).map((route) => ({ entry, route }))
  );
  const teacherBoard: DryRunSetup = { widgets: [], useTeacherBoard: true };

  it('lets a tour copy every step without a missing or invalid key', () => {
    const copied = new Set(
      routes.flatMap(({ route }) => [
        ...(route.path ?? []),
        ...(route.reveal ? [route.reveal] : []),
        ...(route.opened_by ?? []),
      ])
    );
    const rejected = [...copied].flatMap((anchor) =>
      dryRunTour([step(anchor, 'click')], teacherBoard)
        .errors.filter((p) => !p.message.includes('only shows once'))
        .map((p) => p.message)
    );
    expect(rejected).toEqual([]);
  });

  it('opens the panel when a tour copies the whole path', () => {
    const closed = routes.flatMap(({ entry, route }) => {
      if (entry.scope !== 'board' || !route.path?.length) return [];
      const tour = [...route.path, entry.id].map((anchor, i) => ({
        ...step(anchor, 'click'),
        id: `s${i}`,
      }));
      return dryRunTour(tour, teacherBoard)
        .errors.filter((p) => p.step === route.path?.length)
        .map((p) => `${route.surface}: ${p.message}`);
    });
    expect([...new Set(closed)]).toEqual([]);
  });

  it('accepts whichever row the teacher picked for a listed row wildcard', () => {
    const report = dryRunTour(
      [
        step('plcs.open-plc:plcs#row-2', 'click'),
        step('plc-settings.target-picker-open', 'click'),
      ],
      teacherBoard
    );
    expect(messages(report.errors).join(' ')).not.toContain(
      'only shows once "plcs.open-plc'
    );
  });

  const openers = (...anchors: string[]) =>
    messages(
      dryRunTour(
        anchors.map((anchor) => step(anchor, 'click')),
        teacherBoard
      ).errors
    );

  it('lists the library shell opener of the target widget type', () => {
    expect(
      openers(
        'library-shell.card-side-menu-item:video-activity#row-1-item-share.get-link'
      )
    ).toEqual([
      expect.stringContaining(
        'library-shell.card-menu:video-activity#row-* → library-shell.card-side-menu:video-activity#row-1-item-share.'
      ),
    ]);
  });

  it('refuses a library shell opener of another widget type', () => {
    const target =
      'library-shell.card-menu-item:video-activity#row-1-item-edit';
    expect(openers('library-shell.card-menu:quiz#row-*', target)).toEqual([
      expect.stringContaining(
        'Click "library-shell.card-menu:video-activity#row-*"'
      ),
    ]);
    expect(
      openers('library-shell.card-menu:video-activity#row-*', target)
    ).toEqual([]);
    expect(openers(target)).toEqual([]);
  });

  it('still refuses a per-field opener written without a key', () => {
    const report = dryRunTour(
      [step('web-tours.edit:web-tours', 'click')],
      teacherBoard
    );
    expect(messages(report.errors)).toEqual([
      expect.stringContaining('is one control per field'),
    ]);
  });
});
