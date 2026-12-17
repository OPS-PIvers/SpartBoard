// The Comment bank's pure part: sanitizing, edits and highlight tags (docs/plans/COMMENT_BANK.md).

import {
  COMMENT_BANK_MAX_GROUPS,
  COMMENT_BANK_MAX_ITEMS,
  COMMENT_BANK_NAME_MAX,
  COMMENT_BANK_TEXT_MAX,
  type CommentBank,
  type CommentBankGroup,
  type CommentBankItem,
  type CommentBankTag,
  type WrittenAnswerAnnotation,
} from '@/types';

export const EMPTY_COMMENT_BANK: CommentBank = { groups: [], items: [] };

export const STARTER_GROUP_NAME = 'Writing';
export const STARTER_ITEM_NAMES = [
  'Passive voice',
  'Word choice',
  'Clarity',
  'Wordiness',
  'Run-on',
] as const;

const COLORS = new Set(['yellow', 'green', 'pink', 'blue']);
const USES_MAX = 1_000_000;

const freshId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

let idTape: { ids: string[]; next: number; replay: boolean } | null = null;

export const newBankId = (): string => {
  if (!idTape) return freshId();
  if (idTape.replay && idTape.next < idTape.ids.length)
    return idTape.ids[idTape.next++];
  const id = freshId();
  if (!idTape.replay) idTape.ids.push(id);
  return id;
};

/** Runs an edit, recording the ids it makes, or reusing `ids` so a replay on newer data keeps the same ids. */
export function runBankEdit(
  bank: CommentBank,
  edit: (bank: CommentBank) => CommentBank,
  ids?: readonly string[]
): { bank: CommentBank; ids: string[] } {
  const outer = idTape;
  const tape = { ids: ids ? [...ids] : [], next: 0, replay: !!ids };
  idTape = tape;
  try {
    return { bank: edit(bank), ids: tape.ids };
  } finally {
    idTape = outer;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

const cleanName = (v: unknown): string =>
  typeof v === 'string'
    ? v.replace(/\s+/g, ' ').trim().slice(0, COMMENT_BANK_NAME_MAX)
    : '';

const cleanText = (v: unknown): string =>
  typeof v === 'string' ? v.trim().slice(0, COMMENT_BANK_TEXT_MAX) : '';

/** Reads a stored bank defensively: drops malformed rows, duplicates and anything past the caps. */
export function tidyBank(raw: unknown): CommentBank {
  if (!isRecord(raw)) return EMPTY_COMMENT_BANK;
  const groups: CommentBankGroup[] = [];
  const groupIds = new Set<string>();
  for (const g of Array.isArray(raw.groups) ? raw.groups : []) {
    if (!isRecord(g) || typeof g.id !== 'string' || groupIds.has(g.id))
      continue;
    const name = cleanName(g.name);
    if (!name) continue;
    groupIds.add(g.id);
    groups.push({ id: g.id, name });
    if (groups.length >= COMMENT_BANK_MAX_GROUPS) break;
  }
  const items: CommentBankItem[] = [];
  const itemIds = new Set<string>();
  for (const it of Array.isArray(raw.items) ? raw.items : []) {
    if (!isRecord(it) || typeof it.id !== 'string' || itemIds.has(it.id))
      continue;
    const name = cleanName(it.name);
    if (!name) continue;
    itemIds.add(it.id);
    const text = cleanText(it.text);
    items.push({
      id: it.id,
      name,
      ...(text ? { text } : {}),
      ...(typeof it.color === 'string' && COLORS.has(it.color)
        ? { color: it.color as CommentBankItem['color'] }
        : {}),
      ...(typeof it.groupId === 'string' && groupIds.has(it.groupId)
        ? { groupId: it.groupId }
        : {}),
      ...(typeof it.uses === 'number' &&
      Number.isFinite(it.uses) &&
      it.uses >= 1
        ? { uses: Math.min(Math.floor(it.uses), USES_MAX) }
        : {}),
    });
    if (items.length >= COMMENT_BANK_MAX_ITEMS) break;
  }
  return { groups, items };
}

/** A short name from the first words of a comment, cut on a word boundary. */
export function nameFromText(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= COMMENT_BANK_NAME_MAX) return flat;
  const first = /^(.{3,}?)[.!?](\s|$)/.exec(flat)?.[1];
  if (first && first.length <= COMMENT_BANK_NAME_MAX) return first;
  const cut = flat.slice(0, COMMENT_BANK_NAME_MAX);
  const space = cut.lastIndexOf(' ');
  return (space >= 12 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, '');
}

/** Paper grading's old saved comments as bank items, ungrouped (D-R2). */
export function bankFromSnippets(snippets: readonly string[]): CommentBank {
  const items: CommentBankItem[] = [];
  for (const raw of snippets) {
    const text = cleanText(raw);
    if (!text) continue;
    items.push({ id: newBankId(), name: nameFromText(text), text });
    if (items.length >= COMMENT_BANK_MAX_ITEMS) break;
  }
  return { groups: [], items };
}

export type BankItemDraft = Omit<CommentBankItem, 'id'>;

/** Adds an item; null when the bank is full or the name is blank. */
export function addBankItem(
  bank: CommentBank,
  draft: BankItemDraft
): { bank: CommentBank; item: CommentBankItem } | null {
  if (bank.items.length >= COMMENT_BANK_MAX_ITEMS) return null;
  const tidy = tidyBank({
    groups: bank.groups,
    items: [{ ...draft, id: newBankId() }],
  }).items[0];
  if (!tidy) return null;
  return { bank: { ...bank, items: [...bank.items, tidy] }, item: tidy };
}

export function updateBankItem(
  bank: CommentBank,
  id: string,
  patch: Partial<BankItemDraft>
): CommentBank {
  const items = bank.items.map((it) => {
    if (it.id !== id) return it;
    const next: Record<string, unknown> = { ...it, ...patch };
    for (const k of Object.keys(next))
      if (next[k] === undefined) delete next[k];
    return next;
  });
  const tidy = tidyBank({ groups: bank.groups, items });
  // A blank rename is refused rather than dropping the item.
  return tidy.items.length === bank.items.length ? tidy : bank;
}

export function removeBankItem(bank: CommentBank, id: string): CommentBank {
  return { ...bank, items: bank.items.filter((it) => it.id !== id) };
}

/** Moves an item one place up or down among the items of its own group. */
export function moveBankItem(
  bank: CommentBank,
  id: string,
  dir: -1 | 1
): CommentBank {
  const from = bank.items.findIndex((it) => it.id === id);
  if (from < 0) return bank;
  const group = bank.items[from].groupId;
  let to = from + dir;
  while (to >= 0 && to < bank.items.length && bank.items[to].groupId !== group)
    to += dir;
  if (to < 0 || to >= bank.items.length) return bank;
  const items = [...bank.items];
  [items[from], items[to]] = [items[to], items[from]];
  return { ...bank, items };
}

export function addBankGroup(
  bank: CommentBank,
  name: string
): { bank: CommentBank; group: CommentBankGroup } | null {
  const clean = cleanName(name);
  if (!clean || bank.groups.length >= COMMENT_BANK_MAX_GROUPS) return null;
  const existing = bank.groups.find(
    (g) => g.name.toLowerCase() === clean.toLowerCase()
  );
  if (existing) return { bank, group: existing };
  const group = { id: newBankId(), name: clean };
  return { bank: { ...bank, groups: [...bank.groups, group] }, group };
}

export function renameBankGroup(
  bank: CommentBank,
  id: string,
  name: string
): CommentBank {
  const clean = cleanName(name);
  if (!clean) return bank;
  return {
    ...bank,
    groups: bank.groups.map((g) => (g.id === id ? { ...g, name: clean } : g)),
  };
}

/** Removes a group; its items stay, ungrouped. */
export function removeBankGroup(bank: CommentBank, id: string): CommentBank {
  return {
    groups: bank.groups.filter((g) => g.id !== id),
    items: bank.items.map((it) => {
      if (it.groupId !== id) return it;
      const rest = { ...it };
      delete rest.groupId;
      return rest;
    }),
  };
}

/** Adds the starter Writing group and its names, skipping names already in the bank. */
export function addStarterItems(bank: CommentBank): CommentBank {
  const added = addBankGroup(bank, STARTER_GROUP_NAME);
  if (!added) return bank;
  let next = added.bank;
  const have = new Set(next.items.map((it) => it.name.toLowerCase()));
  for (const name of STARTER_ITEM_NAMES) {
    if (have.has(name.toLowerCase())) continue;
    const res = addBankItem(next, { name, groupId: added.group.id });
    if (!res) break;
    next = res.bank;
  }
  return next;
}

/** Items in display order under their group headings; ungrouped items come first. */
export function groupedBankItems(
  bank: CommentBank
): { group: CommentBankGroup | null; items: CommentBankItem[] }[] {
  const out: { group: CommentBankGroup | null; items: CommentBankItem[] }[] =
    [];
  const loose = bank.items.filter((it) => !it.groupId);
  if (loose.length) out.push({ group: null, items: loose });
  for (const group of bank.groups) {
    const items = bank.items.filter((it) => it.groupId === group.id);
    if (items.length) out.push({ group, items });
  }
  return out;
}

/** Toggles one item on a highlight's tags, kept in bank order; undefined when empty. */
export function toggleBankTag(
  current: CommentBankTag[] | undefined,
  item: Pick<CommentBankItem, 'id' | 'name'>,
  bank: CommentBank
): CommentBankTag[] | undefined {
  const existing = current ?? [];
  if (existing.some((t) => t.itemId === item.id)) {
    const next = existing.filter((t) => t.itemId !== item.id);
    return next.length ? next : undefined;
  }
  const order = new Map(bank.items.map((it, i) => [it.id, i]));
  return [...existing, { itemId: item.id, name: item.name }].sort(
    (a, b) =>
      (order.get(a.itemId) ?? Number.MAX_SAFE_INTEGER) -
      (order.get(b.itemId) ?? Number.MAX_SAFE_INTEGER)
  );
}

/** Live name while the item is in the bank, else the saved copy (D2). */
export function bankTagLabel(
  tag: CommentBankTag,
  bank: CommentBank | null | undefined
): string {
  return bank?.items.find((it) => it.id === tag.itemId)?.name ?? tag.name;
}

/** A highlight's comment with an item's text added, skipped when already there. */
export function withBankText(
  comment: string | undefined,
  text: string | undefined
): string | undefined {
  const add = text?.trim();
  const now = comment?.trim() ?? '';
  if (!add || now.includes(add)) return now || undefined;
  return now ? `${now} ${add}` : add;
}

type BankFields = Pick<
  WrittenAnswerAnnotation,
  'bankComments' | 'comment' | 'highlightColor'
>;

/** The change to a highlight when a bank item is toggled: tags, plus its text and color when added (G2, G3). */
export function bankTogglePatch(
  a: BankFields,
  item: Pick<CommentBankItem, 'id' | 'name' | 'text' | 'color'>,
  bank: CommentBank
): BankFields {
  const wasOn = a.bankComments?.some((t) => t.itemId === item.id) ?? false;
  const bankComments = toggleBankTag(a.bankComments, item, bank);
  if (wasOn) return { bankComments };
  return {
    bankComments,
    comment: withBankText(a.comment, item.text),
    ...(item.color && !a.bankComments?.length
      ? { highlightColor: item.color }
      : {}),
  };
}

/** Counts one more tag of an item, for the most used list. */
export function bumpBankUse(bank: CommentBank, id: string): CommentBank {
  if (!bank.items.some((it) => it.id === id)) return bank;
  return {
    ...bank,
    items: bank.items.map((it) =>
      it.id === id
        ? { ...it, uses: Math.min((it.uses ?? 0) + 1, USES_MAX) }
        : it
    ),
  };
}

/** True when every word typed appears in the item's name or text. */
export function bankItemMatches(
  item: Pick<CommentBankItem, 'name' | 'text'>,
  query: string
): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${item.name} ${item.text ?? ''}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** The most tagged items, most first; items never tagged are left out. */
export function mostUsedBankItems<T extends Pick<CommentBankItem, 'uses'>>(
  items: readonly T[],
  limit: number
): T[] {
  return items
    .filter((it) => (it.uses ?? 0) > 0)
    .sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0))
    .slice(0, limit);
}

/** What was typed in a note beyond the text of its tagged comments: the words that search the bank. */
export function noteBankQuery(
  note: string,
  tags: CommentBankTag[] | undefined,
  bank: CommentBank
): string {
  let rest = note;
  for (const tag of tags ?? []) {
    const text = bank.items.find((it) => it.id === tag.itemId)?.text?.trim();
    if (text) rest = rest.replace(text, ' ');
  }
  return rest.replace(/\s+/g, ' ').trim();
}

/** Longest typed text treated as a search rather than a note to keep. */
const SEARCH_WORDS_MAX = 3;

/** A note without its search words, when the typed words look like a search (a few words); longer typed text is kept. */
export function noteWithoutQuery(note: string, query: string): string {
  const words = query.split(/\s+/).filter(Boolean);
  if (!words.length || words.length > SEARCH_WORDS_MAX) return note;
  let out = note;
  for (const w of words) {
    const at = out.lastIndexOf(w);
    if (at >= 0) out = out.slice(0, at) + ' ' + out.slice(at + w.length);
  }
  return out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+$/gm, '')
    .trim();
}

/** The first comment the typed words find that isn't tagged yet, most used first. */
export function topBankMatch(
  bank: CommentBank,
  query: string,
  tagged: ReadonlySet<string>
): CommentBankItem | undefined {
  if (!query.trim()) return undefined;
  const hits = bank.items.filter(
    (it) => !tagged.has(it.id) && bankItemMatches(it, query)
  );
  return [...hits].sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0))[0];
}
