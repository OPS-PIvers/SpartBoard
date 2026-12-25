// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const html = readFileSync(
  resolve(process.cwd(), '.claude/skills/grade-widget/page/index.html'),
  'utf8'
);
const [markup, script] = html.split('<script>');

const card = (id: string) => ({
  id,
  widgetName: id,
  widgetType: id,
  dimension: 'layout',
  criterionId: 'L1',
  criterionName: 'Fit',
  rule: 'Fits',
  measurements: [],
  scriptLevel: null,
  levels: [0, 1, 2].map((level) => ({ level, text: `Level ${level}` })),
  shots: [],
  exemplars: [],
  harness: [],
  na: false,
  previous: null,
  judge: { score: 0, why: '' },
});

const levelButtons = () =>
  [...document.querySelectorAll('button.level')] as HTMLButtonElement[];
const box = (id: string) => document.getElementById(id) as HTMLTextAreaElement;
const press = (target: Element, button = 0) =>
  target.dispatchEvent(
    new MouseEvent('pointerdown', { bubbles: true, button })
  );
const tick = () => new Promise((r) => setTimeout(r));

const set = vi.fn(async (_row: unknown) => undefined);
let grades: (snap: unknown) => void = () => undefined;

beforeAll(async () => {
  const database = {
    collection: () => ({
      onSnapshot: (fn: typeof grades) => {
        grades = fn;
      },
    }),
    doc: () => ({ set, onSnapshot: () => undefined }),
  };
  Object.assign(window, {
    claude: { use: async () => database },
    fetch: async () => ({
      ok: true,
      json: async () => ({
        deckId: 'd',
        mode: 'widget',
        gates: {},
        cards: [card('a'), card('b')],
      }),
    }),
  });
  document.body.innerHTML = markup.replace(/<style>[\s\S]*<\/style>/, '');
  new Function(script.replace('</script>', ''))();
  await vi.waitFor(() => expect(levelButtons()).toHaveLength(3));
  await tick();
});

describe('grading page', () => {
  it('keeps the clicked button in place when the click also saves a note', async () => {
    levelButtons()[1].click();
    box('note-a').value = 'Tight';

    const target = levelButtons()[2];
    press(target);
    box('note-a').dispatchEvent(new Event('change'));
    grades({ docs: [] });
    expect(target.isConnected).toBe(true);
    target.dispatchEvent(new Event('pointerup', { bubbles: true }));
    target.click();
    await tick();

    expect(set).toHaveBeenLastCalledWith(
      expect.objectContaining({ level: 2, note: 'Tight' })
    );
    expect(levelButtons()[2].getAttribute('aria-pressed')).toBe('true');
    expect(box('note-a').value).toBe('Tight');
  });

  it('keeps focus in the next box after the note saves', async () => {
    const note = box('note-a');
    const missed = box('missed-a');
    note.value = 'Tighter';
    press(missed);
    note.dispatchEvent(new Event('change'));
    missed.focus();
    missed.dispatchEvent(new Event('pointerup', { bubbles: true }));
    await tick();

    expect(box('missed-a')).not.toBe(missed);
    expect(document.activeElement).toBe(box('missed-a'));
  });

  it('does not hold the redraw for a right button press', () => {
    const target = levelButtons()[0];
    press(target, 2);
    grades({ docs: [] });
    expect(target.isConnected).toBe(false);
  });

  it.each(['contextmenu', 'keydown', 'pointercancel'])(
    'redraws after %s ends a press',
    async (type) => {
      const target = levelButtons()[0];
      press(target);
      grades({ docs: [] });
      expect(target.isConnected).toBe(true);
      target.dispatchEvent(new Event(type, { bubbles: true }));
      await tick();
      expect(target.isConnected).toBe(false);
    }
  );
});
