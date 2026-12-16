// Comment bank pieces for the grader: picker, save from a note, insert into feedback, and read-only pills.

import React, { useState } from 'react';
import { Bookmark, Check, MessageSquare, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  COMMENT_BANK_MAX_ITEMS,
  COMMENT_BANK_NAME_MAX,
  type CommentBank,
  type CommentBankItem,
  type CommentBankTag,
} from '@/types';
import { tourTypeAttr } from '@/config/tourAnchors';
import {
  ChecklistSelect,
  LIST_GROUP_HEADING,
} from '@/components/common/ChecklistSelect';
import { MenuPanel, MenuRow } from '@/components/common/MenuPanel';
import { Popover } from '@/components/common/Popover';
import { SearchField } from '@/components/common/SearchField';
import { Button } from '@/components/common/Button';
import { Select } from '@/components/common/Select';
import { TextField } from '@/components/common/TextField';
import { useCommentBankContext } from '@/hooks/useCommentBank';
import {
  addBankItem,
  addStarterItems,
  bankTagLabel,
  groupedBankItems,
  nameFromText,
  STARTER_ITEM_NAMES,
} from '@/utils/commentBank';

/** Bank items plus any tag whose item left the bank, so it can still be removed. */
const pickerOptions = (bank: CommentBank, tags: CommentBankTag[]) => {
  const options = groupedBankItems(bank).flatMap(({ group, items }) =>
    items.map((it) => ({
      id: it.id,
      label: it.name,
      ...(group ? { group: group.name } : {}),
    }))
  );
  const known = new Set(bank.items.map((it) => it.id));
  for (const tag of tags)
    if (!known.has(tag.itemId))
      options.push({ id: tag.itemId, label: tag.name });
  return options;
};

/** Picks Comment bank items for one highlight, in a list that opens in place. Renders nothing while the bank is empty. */
export const CommentBankPicker: React.FC<{
  value: CommentBankTag[] | undefined;
  onToggle: (item: CommentBankItem) => void;
  disabled?: boolean;
}> = ({ value, onToggle, disabled = false }) => {
  const { t } = useTranslation();
  const api = useCommentBankContext();
  if (!api || api.loading) return null;
  const tags = value ?? [];
  if (api.bank.items.length === 0 && tags.length === 0) return null;
  const label = t('commentBank.title', 'Comment bank');
  return (
    <div className="flex flex-col">
      <ChecklistSelect
        inline
        label={label}
        anchor={tourTypeAttr('quiz-grading.bank-picker', 'quiz')}
        searchAnchor={tourTypeAttr('quiz-grading.bank-search', 'quiz')}
        options={pickerOptions(api.bank, tags)}
        selected={tags.map((tag) => tag.itemId)}
        summary={
          tags.length
            ? tags.map((tag) => bankTagLabel(tag, api.bank)).join(', ')
            : label
        }
        emptyText={label}
        noMatchesText={t('commentBank.noMatches', 'No matching comments')}
        icon={<MessageSquare className="h-4 w-4 shrink-0 text-slate-400" />}
        disabled={disabled}
        searchFrom={6}
        triggerClassName="flex w-full min-w-0 items-center gap-2 rounded-lg py-1.5 text-left text-sm font-semibold text-slate-700 hover:text-slate-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary disabled:text-slate-400"
        onToggle={(id) => {
          const item =
            api.bank.items.find((it) => it.id === id) ??
            tags
              .filter((tag) => tag.itemId === id)
              .map((tag) => ({ id: tag.itemId, name: tag.name }))[0];
          if (item) onToggle(item);
        }}
      />
    </div>
  );
};

/** Saves a highlight's note as a new bank item, then tags the highlight with it. */
export const SaveToBankButton: React.FC<{
  text: string;
  onSaved: (item: CommentBankItem) => void;
  onOpenChange?: (open: boolean) => void;
}> = ({ text, onSaved, onOpenChange }) => {
  const { t } = useTranslation();
  const api = useCommentBankContext();
  const [form, setForm] = useState<{ name: string; groupId: string } | null>(
    null
  );
  if (!api || api.loading) return null;
  const clean = text.trim();
  if (!clean) return null;
  if (api.bank.items.some((it) => it.text === clean))
    return (
      <span
        role="status"
        className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700"
      >
        <Check aria-hidden className="h-3.5 w-3.5" />
        {t('commentBank.inBank', 'In Comment bank')}
      </span>
    );
  const full = api.bank.items.length >= COMMENT_BANK_MAX_ITEMS;
  if (!form)
    return (
      <Button
        {...tourTypeAttr('quiz-grading.bank-save', 'quiz')}
        variant="quiet"
        size="xs"
        textCase="sentence"
        icon={<Bookmark className="h-3.5 w-3.5" aria-hidden />}
        disabled={full}
        title={
          full
            ? t('commentBank.full', {
                defaultValue: '{{max}} comment limit reached.',
                max: COMMENT_BANK_MAX_ITEMS,
              })
            : undefined
        }
        onClick={() => {
          onOpenChange?.(true);
          setForm({ name: nameFromText(clean), groupId: '' });
        }}
        className="self-start"
      >
        {t('commentBank.saveNote', 'Save note to Comment bank')}
      </Button>
    );
  const save = () => {
    let saved: CommentBankItem | undefined;
    api.update((bank) => {
      const res = addBankItem(bank, {
        name: form.name,
        text: clean,
        ...(form.groupId ? { groupId: form.groupId } : {}),
      });
      saved = res?.item;
      return res ? res.bank : bank;
    });
    setForm(null);
    onOpenChange?.(false);
    if (saved) onSaved(saved);
  };
  return (
    <div
      ref={(el) => el?.scrollIntoView?.({ block: 'nearest' })}
      className="flex flex-col gap-2"
    >
      <TextField
        anchor={tourTypeAttr('quiz-grading.bank-save-name', 'quiz')}
        label={t('commentBank.name', 'Name')}
        size="sm"
        value={form.name}
        maxLength={COMMENT_BANK_NAME_MAX}
        autoFocus
        onChange={(name) => setForm({ ...form, name })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && form.name.trim()) {
            e.preventDefault();
            save();
          }
        }}
      />
      {api.bank.groups.length > 0 && (
        <Select
          anchor={tourTypeAttr('quiz-grading.bank-save-group', 'quiz')}
          label={t('commentBank.group', 'Group')}
          size="sm"
          value={form.groupId}
          onChange={(groupId) => setForm({ ...form, groupId })}
          options={[
            { value: '', label: t('commentBank.noGroup', 'No group') },
            ...api.bank.groups.map((g) => ({ value: g.id, label: g.name })),
          ]}
        />
      )}
      <div className="flex justify-end gap-2">
        <Button
          {...tourTypeAttr('quiz-grading.bank-save-cancel', 'quiz')}
          variant="outline"
          size="xs"
          textCase="sentence"
          onClick={() => {
            setForm(null);
            onOpenChange?.(false);
          }}
        >
          {t('commentBank.cancel', 'Cancel')}
        </Button>
        <Button
          {...tourTypeAttr('quiz-grading.bank-save-confirm', 'quiz')}
          size="xs"
          textCase="sentence"
          disabled={!form.name.trim()}
          onClick={save}
        >
          {t('commentBank.saveShort', 'Save')}
        </Button>
      </div>
    </div>
  );
};

/** Fills an empty Comment bank with the built-in comments, named in full. Renders nothing once the bank has comments. */
export const CommentBankStarterRow: React.FC = () => {
  const api = useCommentBankContext();
  if (!api || api.loading || api.bank.items.length > 0) return null;
  return <StarterRow onAdd={() => api.update(addStarterItems)} />;
};

/** The one row that fills an empty bank with the built-in comments, named in full. */
const StarterRow: React.FC<{ onAdd: () => void }> = ({ onAdd }) => {
  const { t } = useTranslation();
  return (
    <MenuRow
      {...tourTypeAttr('quiz-grading.bank-starter', 'quiz')}
      icon={Plus}
      label={t('commentBank.addStarter', 'Add starter comments')}
      description={STARTER_ITEM_NAMES.join(', ')}
      className="rounded-lg text-sm"
      onClick={onAdd}
    />
  );
};

/** Opens the Comment bank from a free-text box, such as overall feedback, and inserts the picked comment. */
export const CommentBankInsert: React.FC<{
  onInsert: (text: string) => void;
  disabled?: boolean;
  /** `corner`: a small + inside the box's corner. `link`: a text button under the box. */
  look?: 'corner' | 'link';
}> = ({ onInsert, disabled = false, look = 'corner' }) => {
  const { t } = useTranslation();
  const api = useCommentBankContext();
  const [search, setSearch] = useState('');
  if (!api || api.loading || disabled) return null;
  const label = t('commentBank.insert', 'Insert from Comment bank');
  const q = search.trim().toLowerCase();
  const sections = groupedBankItems(api.bank)
    .map(({ group, items }) => ({
      group,
      items: q
        ? items.filter((it) => it.name.toLowerCase().includes(q))
        : items,
    }))
    .filter((sec) => sec.items.length > 0);
  return (
    <Popover
      label={t('commentBank.title', 'Comment bank')}
      triggerLabel={label}
      triggerAnchor={tourTypeAttr('quiz-grading.bank-insert', 'quiz')}
      align={look === 'corner' ? 'end' : 'start'}
      width={260}
      padding="sm"
      onOpenChange={(open) => {
        if (!open) setSearch('');
      }}
      triggerClassName={
        look === 'corner'
          ? 'h-7 w-7 items-center justify-center rounded-md! text-slate-400 hover:bg-slate-100 hover:text-slate-700'
          : 'items-center gap-1.5 rounded-md! px-1 py-0.5 text-sm font-semibold text-slate-600 hover:text-slate-900'
      }
      trigger={
        look === 'corner' ? (
          <span title={label} className="inline-flex">
            <Plus className="h-4 w-4" aria-hidden />
          </span>
        ) : (
          <>
            <MessageSquare className="h-4 w-4" aria-hidden />
            {label}
          </>
        )
      }
    >
      {(close) =>
        api.bank.items.length === 0 ? (
          <StarterRow onAdd={() => api.update(addStarterItems)} />
        ) : (
          <div className="flex max-h-80 flex-col">
            {api.bank.items.length > 8 && (
              <div className="shrink-0 pb-1">
                <SearchField
                  autoFocus
                  value={search}
                  onChange={setSearch}
                  placeholder={t('commentBank.search', 'Search comments')}
                  ariaLabel={t('commentBank.search', 'Search comments')}
                  size="sm"
                />
              </div>
            )}
            <MenuPanel
              look="plain"
              aria-label={label}
              className="flex min-h-0 flex-col"
            >
              {sections.length === 0 && (
                <p className="px-3 py-2 text-sm text-slate-500">
                  {t('commentBank.noMatches', 'No matching comments')}
                </p>
              )}
              {sections.map(({ group, items }) => (
                <React.Fragment key={group?.id ?? 'ungrouped'}>
                  {group && (
                    <p role="presentation" className={LIST_GROUP_HEADING}>
                      {group.name}
                    </p>
                  )}
                  {items.map((it) => (
                    <MenuRow
                      key={it.id}
                      label={it.name}
                      title={it.text ?? it.name}
                      className="shrink-0 rounded-lg"
                      onClick={() => {
                        onInsert(it.text ?? it.name);
                        close();
                      }}
                    />
                  ))}
                </React.Fragment>
              ))}
            </MenuPanel>
          </div>
        )
      }
    </Popover>
  );
};

/** Read-only bank names on a highlight, for the highlights list and student feedback. */
export const CommentBankPills: React.FC<{
  tags: CommentBankTag[] | undefined;
  /** The teacher's bank, so a renamed item shows its live name. */
  bank?: CommentBank | null;
  className?: string;
  tone?: 'light' | 'dark';
}> = ({ tags, bank, className = '', tone = 'light' }) => {
  const { t } = useTranslation();
  if (!tags || tags.length === 0) return null;
  const pillCls =
    tone === 'dark'
      ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
      : 'border-sky-200 bg-sky-50 text-sky-800';
  return (
    <span className={`flex flex-wrap gap-1 ${className}`}>
      <span className="sr-only">
        {t('commentBank.pillsLabel', 'Comments')}:{' '}
      </span>
      {tags.map((tag) => (
        <span
          key={tag.itemId}
          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-tight ${pillCls}`}
        >
          {bankTagLabel(tag, bank)}
        </span>
      ))}
    </span>
  );
};
