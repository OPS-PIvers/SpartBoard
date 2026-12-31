import { describe, expect, it } from 'vitest';
import type { GuidedLearningSet, GuidedLearningStep } from '@/types';
import type { TourRun } from '@/components/tours/tourRuns';
import { buildNameMatcher } from '@/components/widgets/GuidedLearning/components/recorder/redaction';
import { checkFixClues, runFixClues } from './fixClues';
import {
  applyFix,
  clearFoundSuggestion,
  dismissFix,
  fixKey,
  localCheckSuggestion,
  recordCheckSuggestion,
  runSuggestions,
  sharedCheckSuggestion,
  suggestionFor,
  withCheckPicture,
  withStoredPicture,
} from './webTourFixes';
import {
  checkPasses,
  recordCheckResult,
  startCheckRun,
  targetsSignature,
} from './webStepReview';
import { buildTourContent } from '@/components/tours/tourSnapshot';

const step = (id: string, name: string): GuidedLearningStep => ({
  id,
  xPct: 50,
  yPct: 50,
  imageIndex: 0,
  interactionType: 'tooltip',
  label: `Click ${name}`,
  text: '',
  web: {
    urlPattern: 'https://lms.example.com/*',
    action: 'click',
    locator: {
      role: 'button',
      name,
      box: { x: 0.1, y: 0.1, w: 0.1, h: 0.1 },
      frames: [{ urlPattern: 'https://lms.example.com/frame', index: 0 }],
    },
  },
});

const set = (steps = [step('a', 'Save'), step('b', 'Post')]) =>
  ({
    id: 't1',
    title: 'Tour',
    mode: 'tour',
    surface: 'web',
    imageUrls: [],
    steps,
    createdAt: 0,
    updatedAt: 0,
  }) as unknown as GuidedLearningSet;

const run = (over: Partial<TourRun>): TourRun => ({
  v: 5,
  startedAt: 1,
  furthest: 1,
  done: false,
  misses: ['a'],
  surface: 'web',
  weak: [],
  ...over,
});

const fix = { role: 'button', name: 'Save', css: 'form > button.save' };

describe('runSuggestions', () => {
  const published = set().steps;
  const picture = { path: 'web_tour_pictures/t1/new.jpg', w: 4, h: 2 };

  it("carries the newest picture of an admin's own run, never a teacher's (AB-699)", () => {
    const fixes = { a: fix };
    const teacher = run({ fixes, pictures: { a: picture } });
    expect(
      runSuggestions([teacher, teacher], 5, published).get('a')
    ).not.toHaveProperty('picture');
    const newer = { ...picture, path: 'web_tour_pictures/t1/newer.jpg' };
    const admins = [
      run({ fixes, admin: true, startedAt: 9, pictures: { a: newer } }),
      run({ fixes, admin: true, startedAt: 2, pictures: { a: picture } }),
      run({ fixes, startedAt: 10, pictures: { a: picture } }),
    ];
    expect(runSuggestions(admins, 5, published).get('a')).toMatchObject({
      source: 'admin',
      picture: newer,
    });
  });

  it('needs two teacher runs to agree before a fix shows (C16)', () => {
    expect(
      runSuggestions([run({ fixes: { a: fix } })], 5, published).has('a')
    ).toBe(false);
    const two = runSuggestions(
      [
        run({ fixes: { a: fix }, startedAt: 3 }),
        run({ fixes: { a: fix }, startedAt: 9 }),
      ],
      5,
      published
    ).get('a');
    expect(two).toMatchObject({ source: 'teacher', count: 2, at: 9 });
  });

  it("shows an admin's own run after one run", () => {
    expect(
      runSuggestions(
        [run({ fixes: { a: fix }, admin: true })],
        5,
        published
      ).get('a')?.source
    ).toBe('admin');
  });

  it('counts only runs of this version in which the step struggled', () => {
    const out = runSuggestions(
      [
        run({ fixes: { a: fix } }),
        run({ v: 4, fixes: { a: fix } }),
        run({ misses: [], fixes: { a: fix } }),
        run({ misses: [], weak: ['a:score'], fixes: { a: fix } }),
      ],
      5,
      published
    );
    expect(out.get('a')?.count).toBe(2);
  });
});

describe("a teacher's page never reaches a fix (C15)", () => {
  const student = {
    role: 'link',
    name: 'Jane Smith',
    text: 'Jane Smith',
    heading: 'Smith, Jane',
    pageTitle: 'Smith, Jane - Grades',
    css: 'tr.student > a',
    attrs: { ariaLabel: 'Open Jane Smith', name: 'jane_smith' },
  };

  it("keeps only the step's own words and the site's own clues", () => {
    const recorded = { role: 'button', name: 'Save' };
    const out = runFixClues(student, recorded);
    expect(out).toEqual({ role: 'link', name: 'Save', css: 'tr.student > a' });
    expect(JSON.stringify(out)).not.toMatch(/Jane|Smith|Grades/);
  });

  it('never shows a stored run fix with student words, even one written before the filter', () => {
    const stored = run({ fixes: { a: student } });
    const shown = runSuggestions([stored, { ...stored }], 5, set().steps).get(
      'a'
    );
    expect(JSON.stringify(shown)).not.toMatch(/Jane|Smith|Grades/);
  });

  it('drops a site clue that looks like student data, with the roster too', () => {
    const matcher = buildNameMatcher([
      { firstName: 'Jane', lastName: 'Smith' },
    ]);
    const out = runFixClues(
      { css: '#Smith, Jane', attrs: { testId: 'jane-smith', href: '/s/*' } },
      {},
      matcher
    );
    expect(out).toEqual({ attrs: { href: '/s/*' } });
  });

  it("keeps a check run's new words only when they look clean, never its page title", () => {
    const matcher = buildNameMatcher([
      { firstName: 'Jane', lastName: 'Smith' },
    ]);
    const recorded = { role: 'button', name: 'Save' };
    expect(
      checkFixClues(
        { role: 'button', name: 'Save changes', pageTitle: 'Gradebook' },
        recorded,
        matcher
      )
    ).toEqual({ role: 'button', name: 'Save changes' });
    expect(checkFixClues(student, recorded, matcher)).toMatchObject({
      name: 'Save',
    });
    expect(
      JSON.stringify(checkFixClues(student, recorded, matcher))
    ).not.toMatch(/Jane|Smith|Grades/);
  });
});

describe('suggestionFor, applyFix and dismissFix', () => {
  const runs = [run({ fixes: { a: fix } }), run({ fixes: { a: fix } })];

  it('accepting replaces the locator, keeps its frames, and expires the check (C13)', () => {
    let s = set();
    const sig = targetsSignature(s);
    s = startCheckRun(s, 'admin', sig);
    for (const id of ['a', 'b']) s = recordCheckResult(s, sig, id, 'found');
    expect(checkPasses(s)).toBe(true);
    const shown = suggestionFor(
      s,
      s.steps[0],
      runSuggestions(runs, 5, s.steps)
    );
    expect(shown).not.toBeNull();
    if (!shown) return;
    const next = applyFix(s, 'a', shown);
    expect(next.steps[0].web?.locator).toEqual({
      role: 'button',
      name: 'Save',
      css: 'form > button.save',
      box: { x: 0.1, y: 0.1, w: 0.1, h: 0.1 },
      frames: [{ urlPattern: 'https://lms.example.com/frame', index: 0 }],
    });
    expect(checkPasses(next)).toBe(false);
    expect(
      suggestionFor(next, next.steps[0], runSuggestions(runs, 5, s.steps))
    ).toBeNull();
  });

  it('hides a dismissed fix, and one for a step that changed since', () => {
    const s = set();
    const fromRuns = runSuggestions(runs, 5, s.steps);
    const shown = suggestionFor(s, s.steps[0], fromRuns);
    if (!shown) throw new Error('expected a fix');
    const dismissed = dismissFix(s, 'a', shown);
    expect(suggestionFor(dismissed, dismissed.steps[0], fromRuns)).toBeNull();
    const changed = set([step('a', 'Other'), step('b', 'Post')]);
    expect(suggestionFor(changed, changed.steps[0], fromRuns)).toBeNull();
  });

  it('saves a check run fix only for the targets it played, scrubbed', () => {
    const s = set();
    const sig = targetsSignature(s);
    const next = recordCheckSuggestion(
      s,
      sig,
      'b',
      { role: 'button', name: 'Post for kid@school.org', css: 'form > button' },
      7
    );
    const saved = next.webSuggestions?.b;
    expect(saved).toMatchObject({ source: 'check', count: 1, at: 7 });
    expect(JSON.stringify(saved)).not.toContain('kid@school.org');
    expect(suggestionFor(next, next.steps[1], new Map())).toEqual(saved);
    expect(recordCheckSuggestion(s, 'old-sig', 'b', fix, 7)).toBe(s);
  });

  it("keeps the checker's page words out of the shared draft until they use the fix", () => {
    const s = set();
    const sig = targetsSignature(s);
    const seen = {
      role: 'button',
      name: 'Post for Jordan Avery',
      text: 'Grade 7 Science',
      heading: 'Jordan Avery',
      css: 'main > form > button.post',
      attrs: { ariaLabel: 'Jordan Avery', testId: 'post', href: '/c/*/post' },
    };
    const shared = recordCheckSuggestion(s, sig, 'b', seen, 3);
    const stored = JSON.stringify(shared.webSuggestions);
    for (const words of ['Jordan', 'Grade 7', 'Science'])
      expect(stored).not.toContain(words);
    expect(shared.webSuggestions?.b?.locator).toMatchObject({
      role: 'button',
      name: 'Post',
      css: 'main > form > button.post',
      attrs: { testId: 'post', href: '/c/*/post' },
    });
    const own = localCheckSuggestion(s, sig, 'b', seen, 3);
    if (!own) throw new Error('expected a local fix');
    expect(own.locator.name).toBe('Post for Jordan Avery');
    expect(suggestionFor(shared, shared.steps[1], new Map(), own)).toBe(own);
    const used = applyFix(shared, 'b', own);
    expect(used.steps[1].web?.locator.name).toBe('Post for Jordan Avery');
    expect(localCheckSuggestion(s, 'old-sig', 'b', seen, 3)).toBeNull();
  });

  it("drops a check's fix once a later check finds the step clearly", () => {
    let s = set();
    const sig = targetsSignature(s);
    s = recordCheckSuggestion(s, sig, 'b', { ...fix, name: 'Post now' }, 1);
    expect(s.webSuggestions?.b?.locator.name).toBe('Post');
    expect(suggestionFor(s, s.steps[1], new Map())).not.toBeNull();
    s = recordCheckResult(startCheckRun(s, 'admin', sig), sig, 'b', 'found');
    expect(suggestionFor(s, s.steps[1], new Map())).toBeNull();
    expect(clearFoundSuggestion(s, 'b').webSuggestions).toEqual({});
  });

  it("keeps a check run's fresh picture with its fix and swaps it in when the fix is used (C15)", () => {
    const s = set();
    const sig = targetsSignature(s);
    const seen = { ...fix, name: 'Post', css: 'main > button.post' };
    const shared = sharedCheckSuggestion(s, sig, 'b', seen, 4);
    if (!shared) throw new Error('expected a fix');
    const saved = recordCheckSuggestion(s, sig, 'b', seen, 4);
    const picture = { path: 'web_tour_pictures/t1/new.jpg', w: 400, h: 200 };
    const key = fixKey(shared.locator);
    const withPicture = withCheckPicture(saved, 'b', key, picture);
    expect(withPicture.webSuggestions?.b?.picture).toEqual(picture);
    expect(withCheckPicture(saved, 'b', 'other-key', picture)).toBe(saved);
    expect(withCheckPicture(saved, 'a', key, picture)).toBe(saved);
    const again = recordCheckSuggestion(withPicture, sig, 'b', seen, 9);
    expect(again.webSuggestions?.b?.picture).toEqual(picture);
    const shown = suggestionFor(again, again.steps[1], new Map());
    if (!shown) throw new Error('expected a shown fix');
    const used = applyFix(again, 'b', shown);
    expect(used.steps[1].web?.picture).toEqual(picture);
    expect(
      applyFix(saved, 'b', { ...shown, picture: undefined }).steps[1].web
    ).not.toHaveProperty('picture');
  });

  it('keeps any picture not known to be unblurred when the fix is used, so a new capture never undoes a blur', () => {
    const fresh = { path: 'web_tour_pictures/t1/new.jpg', w: 400, h: 200 };
    const shown = {
      locator: { ...fix, name: 'Post' },
      source: 'check' as const,
      count: 1,
      at: 1,
      base: 'x',
      picture: fresh,
    };
    const withPicture = (picture: Record<string, unknown>) => {
      const b = step('b', 'Post');
      if (!b.web) throw new Error('expected a web step');
      return set([
        step('a', 'Save'),
        {
          ...b,
          web: {
            ...b.web,
            picture: {
              path: 'web_tour_pictures/t1/old.jpg',
              w: 1,
              h: 1,
              ...picture,
            },
          },
        },
      ]);
    };
    const blurred = withPicture({ handBlurred: true });
    expect(applyFix(blurred, 'b', shown).steps[1].web?.picture?.path).toBe(
      'web_tour_pictures/t1/old.jpg'
    );
    const marked = withPicture({
      markup: [{ id: 'm', kind: 'box', x: 0, y: 0, w: 0.5, h: 0.5 }],
    });
    expect(applyFix(marked, 'b', shown).steps[1].web?.picture?.path).toBe(
      'web_tour_pictures/t1/old.jpg'
    );
    expect(
      applyFix(withPicture({}), 'b', shown).steps[1].web?.picture?.path
    ).toBe('web_tour_pictures/t1/old.jpg');
    const unblurredMarked = withPicture({
      handBlurred: false,
      markup: [{ id: 'm', kind: 'box', x: 0, y: 0, w: 0.5, h: 0.5 }],
    });
    expect(
      applyFix(unblurredMarked, 'b', shown).steps[1].web?.picture?.path
    ).toBe('web_tour_pictures/t1/old.jpg');
    expect(
      applyFix(withPicture({ handBlurred: false }), 'b', shown).steps[1].web
        ?.picture?.path
    ).toBe('web_tour_pictures/t1/new.jpg');
  });

  it("keeps a stored fix's picture when the same fix comes again without one", () => {
    const picture = { path: 'web_tour_pictures/t1/new.jpg', w: 1, h: 1 };
    const stored = {
      locator: { ...fix, name: 'Post' },
      source: 'check' as const,
      count: 1,
      at: 1,
      base: 'x',
      picture,
    };
    const { picture: _none, ...replayed } = { ...stored, at: 2 };
    expect(withStoredPicture(stored, replayed)).toEqual({
      ...replayed,
      picture,
    });
    const other = { ...replayed, locator: { ...fix, name: 'Other' } };
    expect(withStoredPicture(stored, other)).toBe(other);
    const moved = { ...replayed, base: 'y' };
    expect(withStoredPicture(stored, moved)).toBe(moved);
    const fresh = { ...replayed, picture: { ...picture, path: 'p/2.jpg' } };
    expect(withStoredPicture(stored, fresh)).toBe(fresh);
    expect(withStoredPicture(undefined, replayed)).toBe(replayed);
  });

  it("never attaches a picture to a teacher run's fix", () => {
    const teacher = {
      ...set(),
      webSuggestions: {
        b: {
          locator: fix,
          source: 'teacher' as const,
          count: 2,
          at: 1,
          base: 'x',
        },
      },
    };
    const picture = { path: 'web_tour_pictures/t1/new.jpg', w: 1, h: 1 };
    expect(withCheckPicture(teacher, 'b', fixKey(fix), picture)).toBe(teacher);
  });

  it('never publishes suggestions or dismissals', () => {
    const s = dismissFix(
      recordCheckSuggestion(set(), targetsSignature(set()), 'b', fix, 1),
      'a',
      { locator: fix, source: 'teacher', count: 2, at: 1, base: 'x' }
    );
    const out = buildTourContent(s) as unknown as Record<string, unknown>;
    expect(out.webSuggestions).toBeUndefined();
    expect(out.webFixDismissed).toBeUndefined();
  });
});

describe('fixKey', () => {
  it('ignores position and page title', () => {
    const l = {
      role: 'link',
      name: 'Grades',
      text: 'Grades',
      css: 'a.g',
      heading: 'Course',
      attrs: { testId: 'g', href: '/c/*/g' },
    };
    expect(
      fixKey({ ...l, box: { x: 0, y: 0, w: 1, h: 1 }, pageTitle: 'X' })
    ).toBe(fixKey(l));
    expect(fixKey({ ...l, name: 'Other' })).not.toBe(fixKey(l));
  });
});
