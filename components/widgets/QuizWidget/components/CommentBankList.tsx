// The Comment bank's searchable list, shared by the highlight picker and the feedback +.

import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CommentBank, CommentBankItem } from '@/types';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { SearchField } from '@/components/common/SearchField';
import { MenuPanel } from '@/components/common/MenuPanel';
import { LIST_GROUP_HEADING } from '@/components/common/ChecklistSelect';
import { ANNOTATION_SWATCH_CLS } from '@/utils/annotationColors';
import { groupedBankItems } from '@/utils/commentBank';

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
  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();
  const total = bank.items.length + extra.length;
  const allSections = [
    ...groupedBankItems(bank),
    ...(extra.length ? [{ group: null, items: extra }] : []),
  ];
  const sections = allSections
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
          {it.text && it.text !== it.name && (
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
      <MenuPanel
        look="plain"
        aria-label={label}
        className="scroll-inset flex max-h-72 min-h-0 flex-col overflow-y-auto pb-1"
      >
        {sections.length === 0 && noMatches}
        {sections.map(({ group, items }, i) => (
          <div key={group?.id ?? `loose-${i}`} className="flex flex-col">
            {group && heading(group.name)}
            {items.map(row)}
          </div>
        ))}
      </MenuPanel>
    </div>
  );
};
