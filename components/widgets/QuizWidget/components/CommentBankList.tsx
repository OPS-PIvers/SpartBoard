// The Comment bank's searchable list, shared by the highlight picker and the feedback +.

import React, { use, useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CommentBank, CommentBankItem } from '@/types';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { SearchField } from '@/components/common/SearchField';
import { LIST_GROUP_HEADING } from '@/components/common/ChecklistSelect';
import { ANNOTATION_SWATCH_CLS } from '@/utils/annotationColors';
import { groupedBankItems } from '@/utils/commentBank';
import { CommentBankLookContext } from './commentBankLook';

export type BankRowItem = Pick<
  CommentBankItem,
  'id' | 'name' | 'text' | 'color' | 'groupId'
>;

/** The item's highlight color as a dot; an outlined dot when it has none. */
export const BankColorDot: React.FC<{
  color?: CommentBankItem['color'];
  className?: string;
}> = ({ color, className = 'h-3 w-3' }) => (
  <span
    aria-hidden
    className={`shrink-0 rounded-full ${className} ${
      color ? ANNOTATION_SWATCH_CLS[color] : 'ring-1 ring-inset ring-slate-300'
    }`}
  />
);

const matches = (it: BankRowItem, q: string) =>
  !q ||
  it.name.toLowerCase().includes(q) ||
  (it.text ?? '').toLowerCase().includes(q);

/** Moves focus between the list's rows with the arrow keys. */
const onArrows = (e: React.KeyboardEvent<HTMLElement>) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>('[data-bank-row]')
  );
  if (rows.length === 0) return;
  e.preventDefault();
  const idx = rows.indexOf(document.activeElement as HTMLElement);
  const next =
    e.key === 'ArrowDown'
      ? rows[(idx + 1) % rows.length]
      : rows[idx <= 0 ? rows.length - 1 : idx - 1];
  next?.focus();
};

/** Searchable Comment bank list with each comment's color; `selected` makes rows checkable. */
export const CommentBankList: React.FC<{
  bank: CommentBank;
  /** Ids shown as checked; omit for a list that inserts on click. */
  selected?: ReadonlySet<string>;
  /** Tags whose item left the bank, listed so they can still be removed. */
  extra?: BankRowItem[];
  onPick: (item: BankRowItem) => void;
  label: string;
  searchAnchor?: TourAnchorAttrs;
  autoFocus?: boolean;
}> = ({
  bank,
  selected,
  extra = [],
  onPick,
  label,
  searchAnchor,
  autoFocus = false,
}) => {
  const { t } = useTranslation();
  const look = use(CommentBankLookContext);
  const [search, setSearch] = useState('');
  const [groupId, setGroupId] = useState<string | null>(null);
  const q = search.trim().toLowerCase();
  const total = bank.items.length + extra.length;
  const allSections = [
    ...groupedBankItems(bank),
    ...(extra.length ? [{ group: null, items: extra }] : []),
  ];
  const showGroups = look === 'groups' && bank.groups.length > 0;
  const sections = allSections
    .filter(
      ({ group }) =>
        !showGroups || q || groupId === null || group?.id === groupId
    )
    .map(({ group, items }) => ({
      group,
      items: items.filter((it) => matches(it, q)),
    }))
    .filter((sec) => sec.items.length > 0);
  const first = sections[0]?.items[0];
  const checkable = selected !== undefined;
  const noMatches = (
    <p className="px-3 py-2 text-sm text-slate-500">
      {t('commentBank.noMatches', 'No matching comments')}
    </p>
  );

  const heading = (name: string) => (
    <p role="presentation" className={LIST_GROUP_HEADING}>
      {name}
    </p>
  );

  const row = (it: BankRowItem) => {
    const on = selected?.has(it.id) ?? false;
    const common = {
      type: 'button' as const,
      'data-bank-row': '',
      ...(checkable
        ? { role: 'menuitemcheckbox', 'aria-checked': on }
        : { role: 'menuitem' }),
      title: it.text ?? it.name,
      onClick: () => onPick(it),
    };
    if (look === 'chips')
      return (
        <button
          key={it.id}
          {...common}
          className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${
            on
              ? 'border-slate-800 bg-slate-800 font-semibold text-white'
              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
          }`}
        >
          <BankColorDot color={it.color} className="h-2.5 w-2.5" />
          <span className="truncate">{it.name}</span>
        </button>
      );
    return (
      <button
        key={it.id}
        {...common}
        className={`flex w-full shrink-0 items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-50 focus:outline-hidden focus-visible:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${
          on ? 'bg-slate-100 hover:bg-slate-100' : ''
        }`}
      >
        <BankColorDot color={it.color} className="mt-1 h-3 w-3" />
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-sm ${on ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}
          >
            {it.name}
          </span>
          {look === 'list' && it.text && it.text !== it.name && (
            <span className="block truncate text-xs text-slate-500">
              {it.text}
            </span>
          )}
        </span>
        {checkable && (
          <span className="mt-0.5 w-4 shrink-0 text-brand-blue-primary">
            {on && <Check size={16} aria-hidden />}
          </span>
        )}
      </button>
    );
  };

  return (
    <div
      className="flex min-h-0 flex-col"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          if (!first) return;
          e.preventDefault();
          onPick(first);
          return;
        }
        onArrows(e);
      }}
    >
      {total > 5 && (
        <div className="shrink-0 p-1">
          <SearchField
            autoFocus={autoFocus}
            value={search}
            onChange={setSearch}
            placeholder={t('commentBank.search', 'Search comments')}
            ariaLabel={t('commentBank.search', 'Search comments')}
            anchor={searchAnchor}
            size="sm"
          />
        </div>
      )}
      {showGroups && !q && (
        <div
          role="tablist"
          aria-label={t('commentBank.groups', 'Groups')}
          className="flex shrink-0 flex-wrap gap-1 px-1 pb-1.5"
        >
          {[{ id: null, name: t('commentBank.all', 'All') }, ...bank.groups]
            .filter(
              (g) =>
                g.id === null || bank.items.some((it) => it.groupId === g.id)
            )
            .map((g) => {
              const on = groupId === g.id;
              return (
                <button
                  key={g.id ?? 'all'}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setGroupId(g.id)}
                  className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                    on
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {g.name}
                </button>
              );
            })}
        </div>
      )}
      <div
        role="menu"
        aria-label={label}
        className="scroll-inset flex max-h-72 min-h-0 flex-col overflow-y-auto pb-1"
      >
        {sections.length === 0 && noMatches}
        {sections.map(({ group, items }) => (
          <div key={group?.id ?? 'loose'} className="flex flex-col">
            {group && !(showGroups && groupId) && heading(group.name)}
            {look === 'chips' ? (
              <div className="flex flex-wrap gap-1.5 px-2 pb-1.5 pt-0.5">
                {items.map(row)}
              </div>
            ) : (
              items.map(row)
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
