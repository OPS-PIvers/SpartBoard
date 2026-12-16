// Library page > Comment bank: a teacher's reusable grading comments (docs/plans/COMMENT_BANK.md C4).
import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  FolderPlus,
  MessageSquare,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  COMMENT_BANK_MAX_GROUPS,
  COMMENT_BANK_MAX_ITEMS,
  COMMENT_BANK_NAME_MAX,
  COMMENT_BANK_TEXT_MAX,
  type CommentBankGroup,
  type CommentBankItem,
} from '@/types';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  useTeacherCommentBank,
  type CommentBankApi,
} from '@/hooks/useCommentBank';
import {
  addBankGroup,
  addBankItem,
  addStarterItems,
  moveBankItem,
  removeBankGroup,
  removeBankItem,
  renameBankGroup,
  updateBankItem,
} from '@/utils/commentBank';
import {
  ANNOTATION_COLORS,
  ANNOTATION_SWATCH_CLS,
} from '@/utils/annotationColors';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { SearchField } from '@/components/common/SearchField';
import { Select } from '@/components/common/Select';
import { TextAreaField, TextField } from '@/components/common/TextField';
import { Spinner } from '@/components/common/Spinner';
import { SectionLabel } from '@/components/common/SectionLabel';

const COLOR_NAMES = {
  yellow: 'Yellow',
  green: 'Green',
  pink: 'Pink',
  blue: 'Blue',
} as const;

/** `source` replaces the live bank, for the dev page. */
export const CommentBankSection: React.FC<{ source?: CommentBankApi }> = ({
  source,
}) => {
  const live = useTeacherCommentBank(!!source);
  const api = source ?? live;
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  if (!api || api.loading)
    return (
      <div className="grid flex-1 place-items-center">
        <Spinner size="lg" tone="brand" label="Loading" />
      </div>
    );

  const { bank, update } = api;
  const q = search.trim().toLowerCase();
  const matches = (it: CommentBankItem) =>
    !q ||
    it.name.toLowerCase().includes(q) ||
    (it.text ?? '').toLowerCase().includes(q);
  const full = bank.items.length >= COMMENT_BANK_MAX_ITEMS;

  const newItem = (groupId?: string) => {
    let id: string | undefined;
    update((b) => {
      const res = addBankItem(b, {
        name: 'New comment',
        ...(groupId ? { groupId } : {}),
      });
      id = res?.item.id;
      return res ? res.bank : b;
    });
    if (id) {
      setSearch('');
      setOpenId(id);
    }
  };
  const newGroup = () =>
    update((b) => {
      let n = b.groups.length + 1;
      while (b.groups.some((g) => g.name === `Group ${n}`)) n += 1;
      return addBankGroup(b, `Group ${n}`)?.bank ?? b;
    });

  const sections: {
    group: CommentBankGroup | null;
    items: CommentBankItem[];
  }[] = [
    { group: null, items: bank.items.filter((it) => !it.groupId) },
    ...bank.groups.map((group) => ({
      group,
      items: bank.items.filter((it) => it.groupId === group.id),
    })),
  ];
  const anyMatch = bank.items.some(matches);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-24">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pt-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-xl font-bold text-slate-800">
            Comment bank
          </h2>
          <Button
            {...tourAttr('library-page.bank-new-group')}
            variant="outline"
            size="sm"
            textCase="sentence"
            icon={<FolderPlus className="h-4 w-4" aria-hidden />}
            disabled={bank.groups.length >= COMMENT_BANK_MAX_GROUPS}
            title={
              bank.groups.length >= COMMENT_BANK_MAX_GROUPS
                ? `${COMMENT_BANK_MAX_GROUPS} group limit reached.`
                : undefined
            }
            onClick={newGroup}
          >
            New group
          </Button>
          <Button
            {...tourAttr('library-page.bank-new-comment')}
            size="sm"
            textCase="sentence"
            icon={<Plus className="h-4 w-4" aria-hidden />}
            disabled={full}
            title={
              full
                ? `${COMMENT_BANK_MAX_ITEMS} comment limit reached.`
                : undefined
            }
            onClick={() => newItem()}
          >
            New comment
          </Button>
        </div>
        {bank.items.length === 0 && bank.groups.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
            <MessageSquare className="h-8 w-8 text-slate-400" aria-hidden />
            <p className="text-base font-bold text-slate-800">
              No comments yet
            </p>
            <Button
              {...tourAttr('library-page.bank-starter')}
              variant="outline"
              size="sm"
              textCase="sentence"
              onClick={() => update(addStarterItems)}
            >
              Add starter comments
            </Button>
          </div>
        ) : (
          <>
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search comments"
              ariaLabel="Search comments"
              anchor={tourAttr('library-page.bank-search')}
              size="sm"
            />
            {q && !anyMatch && (
              <p className="py-10 text-center text-sm font-semibold text-slate-600">
                No comments match
              </p>
            )}
            {sections.map(({ group, items }) => {
              const shown = items.filter(matches);
              if (q && shown.length === 0) return null;
              if (!group && items.length === 0) return null;
              return (
                <section
                  key={group?.id ?? 'ungrouped'}
                  className="flex flex-col gap-1.5"
                >
                  {group && (
                    <GroupHeader
                      group={group}
                      rowKey={String(bank.groups.indexOf(group))}
                      count={items.length}
                      onRename={(name) =>
                        update((b) => renameBankGroup(b, group.id, name))
                      }
                      onAdd={full ? undefined : () => newItem(group.id)}
                      onRemove={() =>
                        update((b) => removeBankGroup(b, group.id))
                      }
                    />
                  )}
                  {shown.map((it, index) => (
                    <ItemRow
                      key={it.id}
                      item={it}
                      rowKey={String(bank.items.indexOf(it))}
                      groups={bank.groups}
                      open={openId === it.id}
                      onToggle={() =>
                        setOpenId(openId === it.id ? null : it.id)
                      }
                      onChange={(patch) =>
                        update((b) => updateBankItem(b, it.id, patch))
                      }
                      onMove={
                        q
                          ? undefined
                          : (dir) => update((b) => moveBankItem(b, it.id, dir))
                      }
                      isFirst={index === 0}
                      isLast={index === shown.length - 1}
                      onRemove={() => {
                        update((b) => removeBankItem(b, it.id));
                        if (openId === it.id) setOpenId(null);
                      }}
                    />
                  ))}
                  {group && items.length === 0 && (
                    <p className="px-3 py-2 text-sm text-slate-500">
                      Empty group
                    </p>
                  )}
                </section>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
};

const GroupHeader: React.FC<{
  group: CommentBankGroup;
  rowKey: string;
  count: number;
  onRename: (name: string) => void;
  onAdd?: () => void;
  onRemove: () => void;
}> = ({ group, rowKey, count, onRename, onAdd, onRemove }) => {
  const [draft, setDraft] = useState(group.name);
  const [prevName, setPrevName] = useState(group.name);
  if (prevName !== group.name) {
    setPrevName(group.name);
    setDraft(group.name);
  }
  return (
    <div className="mt-3 flex items-center gap-2 border-b border-slate-200 pb-1.5">
      <TextField
        anchor={tourFieldAttr(
          'library-page.bank-group-name',
          'library-page',
          rowKey
        )}
        aria-label="Group name"
        variant="inline"
        value={draft}
        maxLength={COMMENT_BANK_NAME_MAX}
        onChange={setDraft}
        onBlur={() => (draft.trim() ? onRename(draft) : setDraft(group.name))}
        className="min-w-0 flex-1 text-sm font-bold uppercase tracking-wider text-slate-600"
      />
      <span className="text-xs tabular-nums text-slate-500">{count}</span>
      {onAdd && (
        <IconButton
          {...tourFieldAttr(
            'library-page.bank-group-add',
            'library-page',
            rowKey
          )}
          icon={<Plus className="h-4 w-4" />}
          label={`New comment in ${group.name}`}
          size="sm"
          onClick={onAdd}
        />
      )}
      <IconButton
        {...tourFieldAttr(
          'library-page.bank-group-delete',
          'library-page',
          rowKey
        )}
        icon={<Trash2 className="h-4 w-4" />}
        label={`Delete group ${group.name}`}
        title="Its comments stay, without a group."
        variant="danger-hover"
        size="sm"
        onClick={onRemove}
      />
    </div>
  );
};

const ItemRow: React.FC<{
  item: CommentBankItem;
  rowKey: string;
  groups: CommentBankGroup[];
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<Omit<CommentBankItem, 'id'>>) => void;
  onMove?: (dir: -1 | 1) => void;
  isFirst: boolean;
  isLast: boolean;
  onRemove: () => void;
}> = ({
  item,
  rowKey,
  groups,
  open,
  onToggle,
  onChange,
  onMove,
  isFirst,
  isLast,
  onRemove,
}) => {
  const [name, setName] = useState(item.name);
  const [text, setText] = useState(item.text ?? '');
  return (
    <div
      className={`rounded-xl border bg-white transition-colors ${
        open ? 'border-brand-blue-light shadow-sm' : 'border-slate-200'
      }`}
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <button
          type="button"
          {...tourFieldAttr('library-page.bank-item', 'library-page', rowKey)}
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <span
            aria-hidden
            className={`h-3 w-3 shrink-0 rounded-full ${
              item.color
                ? ANNOTATION_SWATCH_CLS[item.color]
                : 'ring-1 ring-slate-300'
            }`}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-slate-800">
              {item.name}
            </span>
            {item.text && !open && (
              <span className="block truncate text-xs text-slate-500">
                {item.text}
              </span>
            )}
          </span>
        </button>
        {onMove && (
          <>
            <IconButton
              {...tourFieldAttr(
                'library-page.bank-item-up',
                'library-page',
                rowKey
              )}
              icon={<ArrowUp className="h-4 w-4" />}
              label={`Move ${item.name} up`}
              size="sm"
              disabled={isFirst}
              onClick={() => onMove(-1)}
            />
            <IconButton
              {...tourFieldAttr(
                'library-page.bank-item-down',
                'library-page',
                rowKey
              )}
              icon={<ArrowDown className="h-4 w-4" />}
              label={`Move ${item.name} down`}
              size="sm"
              disabled={isLast}
              onClick={() => onMove(1)}
            />
          </>
        )}
        <IconButton
          {...tourFieldAttr(
            'library-page.bank-item-delete',
            'library-page',
            rowKey
          )}
          icon={<Trash2 className="h-4 w-4" />}
          label={`Delete ${item.name}`}
          variant="danger-hover"
          size="sm"
          onClick={onRemove}
        />
      </div>
      {open && (
        <div className="flex flex-col gap-3 border-t border-slate-100 px-3 pt-3 pb-3">
          <TextField
            anchor={tourFieldAttr(
              'library-page.bank-item-name',
              'library-page',
              rowKey
            )}
            label="Name"
            size="sm"
            value={name}
            maxLength={COMMENT_BANK_NAME_MAX}
            onChange={setName}
            onBlur={() =>
              name.trim() ? onChange({ name }) : setName(item.name)
            }
          />
          <TextAreaField
            anchor={tourFieldAttr(
              'library-page.bank-item-text',
              'library-page',
              rowKey
            )}
            label="Comment"
            placeholder="Added to the highlight's note"
            size="sm"
            rows={3}
            resize="none"
            value={text}
            maxLength={COMMENT_BANK_TEXT_MAX}
            onChange={setText}
            onBlur={() => onChange({ text: text.trim() || undefined })}
          />
          <div className="flex flex-wrap items-end gap-4">
            <div
              role="group"
              aria-label="Highlight color"
              className="flex flex-col gap-1.5"
            >
              <SectionLabel
                as="span"
                size="xs"
                weight="semibold"
                tracking="wide"
                tone="strong"
                space="none"
              >
                Highlight color
              </SectionLabel>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  {...tourFieldAttr(
                    'library-page.bank-item-color',
                    'library-page',
                    'none'
                  )}
                  aria-pressed={!item.color}
                  aria-label="No color"
                  title="No color"
                  onClick={() => onChange({ color: undefined })}
                  className={`relative touch-target-expand flex h-7 w-7 items-center justify-center rounded-full bg-white ${
                    !item.color
                      ? 'ring-2 ring-slate-800'
                      : 'ring-1 ring-slate-300'
                  }`}
                >
                  {!item.color && (
                    <Check className="h-3.5 w-3.5 text-slate-700" aria-hidden />
                  )}
                </button>
                {ANNOTATION_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    {...tourFieldAttr(
                      'library-page.bank-item-color',
                      'library-page',
                      c
                    )}
                    aria-pressed={item.color === c}
                    aria-label={COLOR_NAMES[c]}
                    title={COLOR_NAMES[c]}
                    onClick={() => onChange({ color: c })}
                    className={`relative touch-target-expand flex h-7 w-7 items-center justify-center rounded-full ${ANNOTATION_SWATCH_CLS[c]} ${
                      item.color === c
                        ? 'ring-2 ring-slate-800'
                        : 'ring-1 ring-black/15'
                    }`}
                  >
                    {item.color === c && (
                      <Check
                        className="h-3.5 w-3.5 text-slate-900"
                        aria-hidden
                      />
                    )}
                  </button>
                ))}
              </div>
            </div>
            {groups.length > 0 && (
              <Select
                anchor={tourFieldAttr(
                  'library-page.bank-item-group',
                  'library-page',
                  rowKey
                )}
                label="Group"
                size="sm"
                value={item.groupId ?? ''}
                onChange={(groupId) =>
                  onChange({ groupId: groupId || undefined })
                }
                options={[
                  { value: '', label: 'No group' },
                  ...groups.map((g) => ({ value: g.id, label: g.name })),
                ]}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
