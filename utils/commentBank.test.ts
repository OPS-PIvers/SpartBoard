import { describe, expect, it } from 'vitest';
import { COMMENT_BANK_MAX_ITEMS, type CommentBank } from '@/types';
import {
  addBankItem,
  addStarterItems,
  runBankEdit,
  bankFromSnippets,
  bankTagLabel,
  bankItemMatches,
  bankTogglePatch,
  bumpBankUse,
  moveBankItem,
  mostUsedBankItems,
  noteBankQuery,
  noteWithoutQuery,
  topBankMatch,
  nameFromText,
  removeBankGroup,
  STARTER_ITEM_NAMES,
  tidyBank,
  updateBankItem,
  withBankText,
} from './commentBank';

const bank: CommentBank = {
  groups: [{ id: 'g1', name: 'Writing' }],
  items: [
    {
      id: 'a',
      name: 'Passive voice',
      text: 'Try active voice.',
      color: 'pink',
      groupId: 'g1',
    },
    { id: 'b', name: 'Clarity' },
    { id: 'c', name: 'Word choice', groupId: 'g1' },
  ],
};

describe('tidyBank', () => {
  it('drops malformed rows, duplicates and unknown groups', () => {
    const out = tidyBank({
      groups: [
        { id: 'g1', name: ' Writing ' },
        { id: 'g1', name: 'Dup' },
        { id: 'g2' },
      ],
      items: [
        { id: 'a', name: 'A', groupId: 'gone', color: 'purple' },
        { id: 'a', name: 'Again' },
        { id: 'b', name: '   ' },
        'junk',
      ],
    });
    expect(out).toEqual({
      groups: [{ id: 'g1', name: 'Writing' }],
      items: [{ id: 'a', name: 'A' }],
    });
    expect(tidyBank(null)).toEqual({ groups: [], items: [] });
  });
});

describe('nameFromText', () => {
  it('keeps short text and cuts long text on a word', () => {
    expect(nameFromText('  Use a stronger verb. ')).toBe(
      'Use a stronger verb.'
    );
    const name = nameFromText(
      'This sentence uses passive voice and hides who did the action here'
    );
    expect(name.length).toBeLessThanOrEqual(40);
    expect(name).toBe('This sentence uses passive voice and');
    expect(
      nameFromText('Great image. This line carries the whole story.')
    ).toBe('Great image');
  });
});

describe('bankFromSnippets', () => {
  it('turns paper saved comments into ungrouped items with their full text', () => {
    const out = bankFromSnippets(['Show your work.', '', 'Cite the text.']);
    expect(out.groups).toEqual([]);
    expect(out.items.map((it) => [it.name, it.text])).toEqual([
      ['Show your work.', 'Show your work.'],
      ['Cite the text.', 'Cite the text.'],
    ]);
  });
});

describe('editing', () => {
  it('refuses a new item past the limit', () => {
    const full: CommentBank = {
      groups: [],
      items: Array.from({ length: COMMENT_BANK_MAX_ITEMS }, (_, i) => ({
        id: String(i),
        name: `n${i}`,
      })),
    };
    expect(addBankItem(full, { name: 'one more' })).toBeNull();
  });

  it('refuses a blank rename', () => {
    expect(updateBankItem(bank, 'b', { name: '  ' })).toBe(bank);
    expect(updateBankItem(bank, 'b', { name: 'Clear' }).items[1].name).toBe(
      'Clear'
    );
  });

  it('clears a field set to undefined', () => {
    const out = updateBankItem(bank, 'a', { color: undefined });
    expect(out.items[0]).not.toHaveProperty('color');
  });

  it('moves within the same group only', () => {
    const out = moveBankItem(bank, 'c', -1);
    expect(out.items.map((it) => it.id)).toEqual(['c', 'b', 'a']);
    expect(moveBankItem(bank, 'b', -1)).toBe(bank);
  });

  it('keeps a removed group’s items, ungrouped', () => {
    const out = removeBankGroup(bank, 'g1');
    expect(out.groups).toEqual([]);
    expect(out.items.every((it) => !it.groupId)).toBe(true);
  });

  it('adds the starter set once, skipping names already there', () => {
    const once = addStarterItems({
      groups: [],
      items: [{ id: 'x', name: 'Clarity' }],
    });
    expect(once.groups.map((g) => g.name)).toEqual(['Writing']);
    expect(once.items).toHaveLength(STARTER_ITEM_NAMES.length);
    expect(addStarterItems(once).items).toHaveLength(once.items.length);
  });
});

describe('highlight tags', () => {
  it('adds text and color on the first tag, keeps bank order, and removes cleanly', () => {
    const c = bank.items[2];
    const a = bank.items[0];
    const first = bankTogglePatch({ comment: 'Look here.' }, c, bank);
    expect(first).toEqual({
      bankComments: [{ itemId: 'c', name: 'Word choice' }],
      comment: 'Look here.',
    });
    const second = bankTogglePatch(
      { ...first, highlightColor: 'yellow' },
      a,
      bank
    );
    expect(second.bankComments?.map((t) => t.itemId)).toEqual(['a', 'c']);
    expect(second.comment).toBe('Look here. Try active voice.');
    // Color only follows the first bank item on a highlight.
    expect(second.highlightColor).toBeUndefined();
    expect(bankTogglePatch({ comment: 'x' }, a, bank).highlightColor).toBe(
      'pink'
    );
    const off = bankTogglePatch(second, a, bank);
    expect(off).toEqual({
      bankComments: [{ itemId: 'c', name: 'Word choice' }],
    });
    expect(bankTogglePatch(off, c, bank)).toEqual({ bankComments: undefined });
  });

  it('shows the live name, or the saved one once the item is gone', () => {
    const tag = { itemId: 'b', name: 'Old name' };
    expect(bankTagLabel(tag, bank)).toBe('Clarity');
    expect(bankTagLabel({ itemId: 'gone', name: 'Saved' }, bank)).toBe('Saved');
  });

  it('does not add the same text twice', () => {
    expect(withBankText('Try active voice.', 'Try active voice.')).toBe(
      'Try active voice.'
    );
    expect(withBankText(undefined, undefined)).toBeUndefined();
  });
});

describe('runBankEdit', () => {
  it('reuses the recorded ids when an edit is replayed on newer data', () => {
    const first = runBankEdit({ groups: [], items: [] }, (b) =>
      addStarterItems(b)
    );
    expect(first.ids.length).toBe(6);
    const newer: CommentBank = {
      groups: [],
      items: [{ id: 'other', name: 'Strong evidence' }],
    };
    const again = runBankEdit(newer, addStarterItems, first.ids);
    expect(again.bank.groups[0].id).toBe(first.bank.groups[0].id);
    expect(again.bank.items.slice(1).map((it) => it.id)).toEqual(
      first.bank.items.map((it) => it.id)
    );
    expect(again.bank.items[0].id).toBe('other');
  });
});

describe('most used and note search', () => {
  it('counts tags and keeps the count through tidyBank', () => {
    const once = bumpBankUse(bank, 'b');
    const twice = bumpBankUse(once, 'b');
    expect(twice.items.find((it) => it.id === 'b')?.uses).toBe(2);
    expect(tidyBank(twice).items.find((it) => it.id === 'b')?.uses).toBe(2);
    expect(bumpBankUse(bank, 'gone')).toBe(bank);
  });

  it('drops a bad count when reading a stored bank', () => {
    const raw = { groups: [], items: [{ id: 'x', name: 'X', uses: -3 }] };
    expect(tidyBank(raw).items[0]).toEqual({ id: 'x', name: 'X' });
  });

  it('lists only tagged items, most used first', () => {
    const items = [{ id: 'a', uses: 2 }, { id: 'b' }, { id: 'c', uses: 5 }];
    expect(mostUsedBankItems(items, 5).map((it) => it.id)).toEqual(['c', 'a']);
    expect(mostUsedBankItems(items, 1).map((it) => it.id)).toEqual(['c']);
  });

  it('matches every typed word in the name or text', () => {
    expect(bankItemMatches(bank.items[0], 'activ pass')).toBe(true);
    expect(bankItemMatches(bank.items[0], 'active clarity')).toBe(false);
    expect(bankItemMatches(bank.items[0], '  ')).toBe(true);
  });

  it('searches with what was typed beyond tagged comments', () => {
    const tags = [{ itemId: 'a', name: 'Passive voice' }];
    expect(noteBankQuery('Try active voice. clar', tags, bank)).toBe('clar');
    expect(noteBankQuery('Try active voice.', tags, bank)).toBe('');
    expect(noteBankQuery('word', undefined, bank)).toBe('word');
  });

  it('drops a short search, wherever it sits, and keeps longer typed notes', () => {
    expect(noteWithoutQuery('Try  active voice. clar', 'clar')).toBe(
      'Try active voice.'
    );
    expect(noteWithoutQuery('wo Try active voice. rd', 'wo rd')).toBe(
      'Try active voice.'
    );
    expect(noteWithoutQuery('First line.\nSecond line. ev', 'ev')).toBe(
      'First line.\nSecond line.'
    );
    const typed = 'Nice thesis, but cite your source';
    expect(noteWithoutQuery(typed, typed)).toBe(typed);
  });

  it('finds the most used untagged match', () => {
    const used = bumpBankUse(bank, 'c');
    expect(topBankMatch(used, 'o', new Set())?.id).toBe('c');
    expect(topBankMatch(used, 'o', new Set(['c']))?.id).toBe('a');
    expect(topBankMatch(used, '', new Set())).toBeUndefined();
  });
});
