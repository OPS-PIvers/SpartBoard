// Comment bank pieces for the grader: picker, save from a note, insert into feedback, and read-only pills.

import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  MessageSquare,
  Plus,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  COMMENT_BANK_MAX_ITEMS,
  COMMENT_BANK_NAME_MAX,
  type CommentBank,
  type CommentBankItem,
  type CommentBankTag,
} from '@/types';
import { tourTypeAttr } from '@/config/tourAnchors';
import { MenuRow } from '@/components/common/MenuPanel';
import { Popover } from '@/components/common/Popover';
import { IconButton } from '@/components/common/IconButton';
import { useClickOutside } from '@/hooks/useClickOutside';
import { BankColorDot, CommentBankList } from './CommentBankList';
import { Button } from '@/components/common/Button';
import { Select } from '@/components/common/Select';
import { TextField } from '@/components/common/TextField';
import {
  useCommentBankContext,
  type CommentBankApi,
} from '@/hooks/useCommentBank';
import {
  addBankItem,
  addStarterItems,
  bankTagLabel,
  nameFromText,
  removeBankItem,
  updateBankItem,
  STARTER_ITEM_NAMES,
} from '@/utils/commentBank';

/** Edit and delete for the picker rows, saved straight to the bank. */
const bankEdits = (api: CommentBankApi) => ({
  onEdit: (id: string, patch: Partial<Omit<CommentBankItem, 'id'>>) =>
    api.update((bank) => updateBankItem(bank, id, patch)),
  onRemove: (id: string) => api.update((bank) => removeBankItem(bank, id)),
});

/** Picks Comment bank items for one highlight, in a list that opens in place. Renders nothing while the bank is empty. */
export const CommentBankPicker: React.FC<{
  value: CommentBankTag[] | undefined;
  onToggle: (item: CommentBankItem) => void;
  disabled?: boolean;
}> = ({ value, onToggle, disabled = false }) => {
  const { t } = useTranslation();
  const api = useCommentBankContext();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useClickOutside(boxRef, () => setOpen(false));
  if (!api || api.loading) return null;
  const tags = value ?? [];
  if (api.bank.items.length === 0 && tags.length === 0) return null;
  const label = t('commentBank.title', 'Comment bank');
  const known = new Map(api.bank.items.map((it) => [it.id, it]));
  const extra = tags
    .filter((tag) => !known.has(tag.itemId))
    .map((tag) => ({ id: tag.itemId, name: tag.name }));
  return (
    <div
      ref={boxRef}
      className="flex flex-col"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        setOpen(false);
      }}
    >
      <button
        {...tourTypeAttr('quiz-grading.bank-picker', 'quiz')}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg py-1.5 text-left text-sm font-semibold text-slate-700 hover:text-slate-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary disabled:text-slate-400"
      >
        <MessageSquare className="h-4 w-4 shrink-0 text-slate-400" />
        {tags.length === 0 ? (
          <span className="min-w-0 flex-1 truncate">{label}</span>
        ) : (
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-0.5">
            {tags.map((tag) => (
              <span
                key={tag.itemId}
                className="flex min-w-0 max-w-full items-center gap-1"
              >
                <BankColorDot
                  color={known.get(tag.itemId)?.color}
                  className="h-2.5 w-2.5"
                />
                <span className="truncate">{bankTagLabel(tag, api.bank)}</span>
              </span>
            ))}
          </span>
        )}
        <ChevronDown
          size={16}
          className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>
      {open && (
        <CommentBankList
          bank={api.bank}
          selected={new Set(tags.map((tag) => tag.itemId))}
          extra={extra}
          label={label}
          searchAnchor={tourTypeAttr('quiz-grading.bank-search', 'quiz')}
          autoFocus
          onPick={(it) => onToggle(known.get(it.id) ?? it)}
          {...bankEdits(api)}
        />
      )}
    </div>
  );
};

// One look for the quiet + in a text box's corner.
const CORNER_PLUS =
  'h-7 w-7 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-800';

/** The + in a highlight's note box that opens the Comment bank. Renders nothing while the bank is empty. */
export const CommentBankNoteButton: React.FC<{
  value: CommentBankTag[] | undefined;
  onOpen: () => void;
}> = ({ value, onOpen }) => {
  const { t } = useTranslation();
  const api = useCommentBankContext();
  if (!api || api.loading) return null;
  if (api.bank.items.length === 0 && !(value?.length ?? 0)) return null;
  const label = t('commentBank.insert', 'Insert from Comment bank');
  return (
    <button
      {...tourTypeAttr('quiz-grading.bank-picker', 'quiz')}
      type="button"
      aria-label={label}
      title={label}
      onClick={onOpen}
      className={`inline-flex ${CORNER_PLUS} focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary`}
    >
      <Plus className="h-4 w-4" aria-hidden />
    </button>
  );
};

/** The Comment bank listed under a highlight's note, one click per comment. Renders nothing while the bank is empty. */
export const CommentBankInline: React.FC<{
  value: CommentBankTag[] | undefined;
  onToggle: (item: CommentBankItem) => void;
  compact?: boolean;
}> = ({ value, onToggle, compact = false }) => {
  const { t } = useTranslation();
  const api = useCommentBankContext();
  if (!api || api.loading) return null;
  const tags = value ?? [];
  if (api.bank.items.length === 0 && tags.length === 0) return null;
  const label = t('commentBank.title', 'Comment bank');
  const known = new Map(api.bank.items.map((it) => [it.id, it]));
  const extra = tags
    .filter((tag) => !known.has(tag.itemId))
    .map((tag) => ({ id: tag.itemId, name: tag.name }));
  return (
    <div className="flex flex-col px-1.5 pt-1.5">
      <p className="px-2.5 pb-0.5 text-xs font-bold text-slate-500">{label}</p>
      <CommentBankList
        bank={api.bank}
        selected={new Set(tags.map((tag) => tag.itemId))}
        extra={extra}
        label={label}
        searchAnchor={tourTypeAttr('quiz-grading.bank-search', 'quiz')}
        compact={compact}
        maxHeightClass={compact ? 'max-h-40' : 'max-h-48'}
        onPick={(it) => onToggle(known.get(it.id) ?? it)}
        {...bankEdits(api)}
      />
    </div>
  );
};

/** The Comment bank in place of a highlight's editor, with a back arrow. Picking a comment toggles it and goes back. */
export const CommentBankPanel: React.FC<{
  value: CommentBankTag[] | undefined;
  onToggle: (item: CommentBankItem) => void;
  onBack: () => void;
}> = ({ value, onToggle, onBack }) => {
  const { t } = useTranslation();
  const api = useCommentBankContext();
  if (!api || api.loading) return null;
  const tags = value ?? [];
  const label = t('commentBank.title', 'Comment bank');
  const known = new Map(api.bank.items.map((it) => [it.id, it]));
  const extra = tags
    .filter((tag) => !known.has(tag.itemId))
    .map((tag) => ({ id: tag.itemId, name: tag.name }));
  return (
    <div
      className="flex flex-col p-1.5"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        onBack();
      }}
    >
      <div className="flex items-center gap-1 pb-1">
        <IconButton
          {...tourTypeAttr('quiz-grading.bank-back', 'quiz')}
          icon={<ArrowLeft className="h-4 w-4" />}
          label={t('commentBank.back', 'Back')}
          size="sm"
          onClick={onBack}
        />
        <span className="text-sm font-bold text-slate-800">{label}</span>
      </div>
      <CommentBankList
        bank={api.bank}
        selected={new Set(tags.map((tag) => tag.itemId))}
        extra={extra}
        label={label}
        searchAnchor={tourTypeAttr('quiz-grading.bank-search', 'quiz')}
        autoFocus
        onPick={(it) => {
          onToggle(known.get(it.id) ?? it);
          onBack();
        }}
        {...bankEdits(api)}
      />
    </div>
  );
};

/** Saves a highlight's note and color as a new bank item, then tags the highlight with it. */
export const SaveToBankButton: React.FC<{
  text: string;
  /** The highlight's color, saved with the comment. */
  color?: CommentBankItem['color'];
  onSaved: (item: CommentBankItem) => void;
  onOpenChange?: (open: boolean) => void;
}> = ({ text, color, onSaved, onOpenChange }) => {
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
        ...(color ? { color } : {}),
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
  if (!api || api.loading || disabled) return null;
  const label = t('commentBank.insert', 'Insert from Comment bank');
  return (
    <Popover
      label={t('commentBank.title', 'Comment bank')}
      triggerLabel={label}
      triggerAnchor={tourTypeAttr('quiz-grading.bank-insert', 'quiz')}
      align={look === 'corner' ? 'end' : 'start'}
      width={288}
      padding="sm"
      triggerClassName={
        look === 'corner'
          ? CORNER_PLUS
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
          <CommentBankList
            bank={api.bank}
            label={label}
            autoFocus
            onPick={(it) => {
              onInsert(it.text ?? it.name);
              close();
            }}
            {...bankEdits(api)}
          />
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
