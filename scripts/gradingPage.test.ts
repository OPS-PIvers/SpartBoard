// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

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
  judge: null,
});

const levelButtons = () =>
  [...document.querySelectorAll('button.level')] as HTMLButtonElement[];

describe('grading page', () => {
  it('keeps the clicked button in place when the click also saves a note', async () => {
    const set = vi.fn(async (_row: unknown) => undefined);
    let grades: (snap: unknown) => void = () => undefined;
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
    await new Promise((r) => setTimeout(r));

    levelButtons()[1].click();
    const note = document.querySelector('textarea') as HTMLTextAreaElement;
    note.value = 'Tight';

    const target = levelButtons()[2];
    target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    note.dispatchEvent(new Event('change'));
    grades({ docs: [] });
    expect(target.isConnected).toBe(true);
    target.dispatchEvent(new Event('pointerup', { bubbles: true }));
    target.click();
    await new Promise((r) => setTimeout(r));

    expect(set).toHaveBeenLastCalledWith(
      expect.objectContaining({ level: 2, note: 'Tight' })
    );
    expect(levelButtons()[2].getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('textarea')?.value).toBe('Tight');
  });
});
