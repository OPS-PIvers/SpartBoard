// The Comment bank's searchable list, shared by the highlight picker and the feedback +.

import React, { useState } from 'react';
import { Check, Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CommentBank, CommentBankItem } from '@/types';
import { tourFieldAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import {
  CommentBankItemFields,
  type CommentBankFieldAnchors,
} from '@/components/common/commentBank/CommentBankItemFields';
import type { CommentBankGroupTools } from '@/components/common/commentBank/CommentBankGroupField';
import { SearchField } from '@/components/common/SearchField';
import { MenuPanel } from '@/components/common/MenuPanel';
import { LIST_GROUP_HEADING } from '@/components/common/ChecklistSelect';
import { ANNOTATION_SWATCH_CLS } from '@/utils/annotationColors';
import {
  bankItemMatches,
  groupedBankItems,
  mostUsedBankItems,
  topBankMatch,
} from '@/utils/commentBank';

export type BankRowItem = Pick<
  CommentBankItem,
  'id' | 'name' | 'text' | 'color' | 'groupId' | 'uses'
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

const GRADER_FIELD_ANCHORS: CommentBankFieldAnchors = {
  name: (k) => tourFieldAttr('quiz-grading.bank-edit-name', 'quiz', k),
  text: (k) => tourFieldAttr('quiz-grading.bank-edit-text', 'quiz', k),
  color: (k) => tourFieldAttr('quiz-grading.bank-edit-color', 'quiz', k),
  group: (k) => tourFieldAttr('quiz-grading.bank-edit-group', 'quiz', k),
};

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
  /** Edits a comment in the bank; adds a pencil to each row. */
  onEdit?: (id: string, patch: Partial<Omit<CommentBankItem, 'id'>>) => void;
  onRemove?: (id: string) => void;
  /** New group and group editing in a comment's edit fields. */
  groupTools?: CommentBankGroupTools;
  /** One line per row (color and name), for lists that stay open. */
  compact?: boolean;
  /** Height cap of the scrolling rows. */
  maxHeightClass?: string;
  /** Words typed somewhere else, such as the note; replaces the list's own search box. */
  query?: string;
  /** Shows this many of the most used comments first. */
  mostUsed?: number;
}> = ({
  bank,
  selected,
  extra = [],
  onPick,
  label,
  searchAnchor,
  autoFocus = false,
  onEdit,
  onRemove,
  groupTools,
  compact = false,
  maxHeightClass = 'max-h-72',
  query,
  mostUsed = 0,
}) => {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const outside = query !== undefined;
  const q = (outside ? query : search).trim();
  const total = bank.items.length + extra.length;
  const everything: BankRowItem[] = [...bank.items, ...extra];
  const top = mostUsed > 0 && !q ? mostUsedBankItems(bank.items, mostUsed) : [];
  const topIds = new Set(top.map((it) => it.id));
  const sections: { key: string; heading?: string; items: BankRowItem[] }[] = q
    ? [
        {
          key: 'matches',
          items: everything
            .filter((it) => bankItemMatches(it, q))
            .sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0)),
        },
      ]
    : [
        ...(top.length
          ? [
              {
                key: 'most-used',
                heading: t('commentBank.mostUsed', 'Most used'),
                items: top,
              },
            ]
          : []),
        ...groupedBankItems(bank).map(({ group, items }, i) => ({
          key: group?.id ?? `loose-${i}`,
          heading:
            group?.name ??
            (top.length ? t('commentBank.other', 'Other') : undefined),
          items: items.filter((it) => !topIds.has(it.id)),
        })),
        ...(extra.length ? [{ key: 'extra', items: extra }] : []),
      ];
  const shown = sections.filter((sec) => sec.items.length > 0);
  const enterId =
    outside && q ? topBankMatch(bank, q, selected ?? new Set())?.id : undefined;
  const first = shown[0]?.items[0];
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
    const pick = (
      <button
        {...common}
        className={`flex shrink-0 items-start gap-2.5 min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-50 focus:outline-hidden focus-visible:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${
          on ? 'bg-slate-100 hover:bg-slate-100' : ''
        }`}
      >
        <BankColorDot color={it.color} className="mt-1 h-3 w-3" />
        <span className="min-w-0 flex-1">
          <span
            className={`block text-sm ${compact ? 'wrap-break-word' : 'truncate'} ${on ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}
          >
            {it.name}
            {it.id === enterId && (
              <kbd className="ml-2 inline-block rounded-sm border border-slate-200 px-1 align-[1px] font-sans text-xxs font-semibold text-slate-500">
                {t('commentBank.enterKey', 'Enter')}
              </kbd>
            )}
          </span>
          {!compact && it.text && it.text !== it.name && (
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
    const index = bank.items.findIndex((b) => b.id === it.id);
    const stored = index >= 0 ? bank.items[index] : undefined;
    if (!onEdit || !stored)
      return <React.Fragment key={it.id}>{pick}</React.Fragment>;
    return (
      <div key={it.id} className="flex shrink-0 items-start">
        {pick}
        <IconButton
          {...tourFieldAttr('quiz-grading.bank-edit', 'quiz', String(index))}
          icon={<Pencil className="h-3.5 w-3.5" />}
          label={t('commentBank.edit', {
            defaultValue: 'Edit {{name}}',
            name: it.name,
          })}
          size="sm"
          variant="ghost"
          className="mt-1 shrink-0"
          onClick={() => setEditingId(it.id)}
        />
      </div>
    );
  };

  const editIndex = editingId
    ? bank.items.findIndex((b) => b.id === editingId)
    : -1;
  if (onEdit && editIndex >= 0) {
    const item = bank.items[editIndex];
    const rowKey = String(editIndex);
    return (
      <div className="flex flex-col gap-3 px-1 pt-1 pb-1.5">
        <CommentBankItemFields
          key={item.id}
          item={item}
          groups={bank.groups}
          onChange={(patch) => onEdit(item.id, patch)}
          anchors={GRADER_FIELD_ANCHORS}
          rowKey={rowKey}
          autoFocusName
          groupTools={groupTools}
        />
        <div className="flex items-center justify-between gap-2">
          {onRemove ? (
            <Button
              {...tourFieldAttr(
                'quiz-grading.bank-edit-delete',
                'quiz',
                rowKey
              )}
              variant="ghost-danger"
              size="xs"
              textCase="sentence"
              icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />}
              onClick={() => {
                setEditingId(null);
                onRemove(item.id);
              }}
            >
              {t('commentBank.delete', 'Delete')}
            </Button>
          ) : (
            <span />
          )}
          <Button
            {...tourFieldAttr('quiz-grading.bank-edit-done', 'quiz', rowKey)}
            variant="outline"
            size="xs"
            textCase="sentence"
            onClick={() => setEditingId(null)}
          >
            {t('commentBank.done', 'Done')}
          </Button>
        </div>
      </div>
    );
  }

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
      {!outside && total > 5 && (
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
        className={`scroll-inset flex ${maxHeightClass} min-h-0 flex-col overflow-y-auto pb-1`}
      >
        {shown.length === 0 && noMatches}
        {shown.map(({ key, heading: name, items }) => (
          <div key={key} className="flex flex-col">
            {name && heading(name)}
            {items.map(row)}
          </div>
        ))}
      </MenuPanel>
    </div>
  );
};
