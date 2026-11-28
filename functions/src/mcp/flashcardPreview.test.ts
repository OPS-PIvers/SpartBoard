import { describe, expect, it } from 'vitest';
import type { ToolContext } from './activity';
import { flashcardView, runWithPreview } from './apps';
import type { FlashcardCard, FlashcardSet } from './flashcardStore';
import { withoutMeta } from './toolKit';

const card = (
  id: string,
  extra: Partial<FlashcardCard> = {}
): FlashcardCard => ({
  id,
  term: `term ${id}`,
  definition: `definition ${id}`,
  ...extra,
});

const set = (cards: FlashcardCard[]): FlashcardSet => ({
  id: 's1',
  title: 'Spanish food',
  termLanguage: 'es-MX',
  definitionLanguage: 'en-US',
  cards,
  createdAt: 1,
  updatedAt: 2,
});

const ctx = { uid: 'u1', email: 't@example.com' } as unknown as ToolContext;

describe('flashcardView', () => {
  it('numbers cards from 1, copies pictures and marks nothing without a previous set', () => {
    const view = flashcardView(
      set([
        card('a', { termImageUrl: 'https://x/t.png' }),
        card('b', { definitionImageUrl: 'https://x/d.png', speak: { k: 1 } }),
      ])
    );
    expect(view).toMatchObject({
      view: 'flashcards',
      set_id: 's1',
      title: 'Spanish food',
      description: '',
      term_language: 'es-MX',
      definition_language: 'en-US',
      updated_at: 2,
    });
    expect(view.cards).toEqual([
      {
        n: 1,
        id: 'a',
        term: 'term a',
        definition: 'definition a',
        term_image_url: 'https://x/t.png',
        definition_image_url: null,
        changed: false,
      },
      {
        n: 2,
        id: 'b',
        term: 'term b',
        definition: 'definition b',
        term_image_url: null,
        definition_image_url: 'https://x/d.png',
        changed: false,
      },
    ]);
  });

  it('marks new and edited cards, not untouched or only reordered ones', () => {
    const previous = set([
      card('same'),
      card('term'),
      card('def'),
      card('pic'),
      card('moved'),
    ]);
    const next = set([
      card('moved'),
      card('same'),
      card('term', { term: 'new term' }),
      card('def', { definition: 'new definition' }),
      card('pic', { termImageUrl: 'https://x/new.png' }),
      card('new'),
    ]);
    const changed = Object.fromEntries(
      flashcardView(next, previous).cards.map((c) => [c.id, c.changed])
    );
    expect(changed).toEqual({
      moved: false,
      same: false,
      term: true,
      def: true,
      pic: true,
      new: true,
    });
  });
});

describe('runWithPreview enabled', () => {
  const body = () =>
    Promise.resolve({ result: { set_id: 's1' }, view: { view: 'flashcards' } });

  it('returns only the result when the card is off', async () => {
    const out = await runWithPreview('get_flashcard_set', ctx, body, () =>
      Promise.resolve(false)
    );
    expect(out.structuredContent).toBeUndefined();
    expect(JSON.stringify(out.content)).not.toContain('preview_shown');
    expect(JSON.stringify(out.content)).toContain('s1');
  });

  it('adds the view and the note when the card is on', async () => {
    const out = await runWithPreview('get_flashcard_set', ctx, body, () =>
      Promise.resolve(true)
    );
    expect(out.structuredContent).toEqual({ view: 'flashcards' });
    expect(JSON.stringify(out.content)).toContain('preview_shown');
  });
});

describe('withoutMeta', () => {
  it('drops _meta only from tools in the set', () => {
    const meta = { ui: { resourceUri: 'ui://x' } };
    const uncarded = new Set(['get_flashcard_set']);
    expect(
      withoutMeta({ name: 'get_flashcard_set', _meta: meta }, uncarded)
    ).toEqual({ name: 'get_flashcard_set' });
    expect(withoutMeta({ name: 'get_rubric', _meta: meta }, uncarded)).toEqual({
      name: 'get_rubric',
      _meta: meta,
    });
  });
});
