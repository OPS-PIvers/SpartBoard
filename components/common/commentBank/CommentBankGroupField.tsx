// A comment's Group select, with New group and rename or delete of the selected group.
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  COMMENT_BANK_MAX_GROUPS,
  COMMENT_BANK_NAME_MAX,
  type CommentBank,
  type CommentBankGroup,
} from '@/types';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import {
  addBankGroup,
  removeBankGroup,
  renameBankGroup,
} from '@/utils/commentBank';
import { Select } from '@/components/common/Select';
import { TextField } from '@/components/common/TextField';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';

export interface CommentBankGroupTools {
  updateBank: (edit: (bank: CommentBank) => CommentBank) => void;
  anchors: Omit<CommentBankGroupAnchors, 'select'>;
}

export interface CommentBankGroupAnchors {
  select: TourAnchorAttrs;
  add: TourAnchorAttrs;
  edit: TourAnchorAttrs;
  name: TourAnchorAttrs;
  save: TourAnchorAttrs;
  remove: TourAnchorAttrs;
}

/** Without `updateBank` it is only the select, shown once a group exists. */
export const CommentBankGroupField: React.FC<{
  groups: CommentBankGroup[];
  value: string;
  onChange: (groupId: string) => void;
  select: TourAnchorAttrs;
  /** Adds New group and editing of the selected group. */
  tools?: CommentBankGroupTools;
}> = ({ groups, value, onChange, select, tools }) => {
  const updateBank = tools?.updateBank;
  const anchors = { select, ...tools?.anchors } as CommentBankGroupAnchors;
  const { t } = useTranslation();
  const [draft, setDraft] = useState<{ id: string | null; name: string }>();
  const current = groups.find((g) => g.id === value);
  const full = groups.length >= COMMENT_BANK_MAX_GROUPS;

  if (draft && updateBank) {
    const close = () => setDraft(undefined);
    const save = () => {
      const name = draft.name.trim();
      if (!name) return close();
      if (draft.id) {
        const id = draft.id;
        updateBank((b) => renameBankGroup(b, id, name));
      } else {
        let id: string | undefined;
        updateBank((b) => {
          const res = addBankGroup(b, name);
          id = res?.group.id;
          return res ? res.bank : b;
        });
        if (id) onChange(id);
      }
      close();
    };
    return (
      <div className="flex min-w-0 items-end gap-1">
        <TextField
          anchor={anchors.name}
          label={
            draft.id
              ? t('commentBank.groupName', 'Group name')
              : t('commentBank.newGroup', 'New group')
          }
          size="sm"
          value={draft.name}
          maxLength={COMMENT_BANK_NAME_MAX}
          autoFocus
          onChange={(name) => setDraft({ ...draft, name })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              save();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        />
        <IconButton
          {...anchors.save}
          icon={<Check className="h-4 w-4" />}
          label={t('commentBank.saveGroup', 'Save group')}
          size="sm"
          variant="ghost"
          disabled={!draft.name.trim()}
          onClick={save}
        />
        {/* no-tour-anchor: Cancel only closes the group name field */}
        <IconButton
          icon={<X className="h-4 w-4" />}
          label={t('commentBank.cancel', 'Cancel')}
          size="sm"
          variant="ghost"
          onClick={close}
        />
        {draft.id && (
          <IconButton
            {...anchors.remove}
            icon={<Trash2 className="h-4 w-4" />}
            label={t('commentBank.deleteGroup', 'Delete group')}
            title={t(
              'commentBank.deleteGroupHint',
              'Its comments stay, without a group.'
            )}
            size="sm"
            variant="danger-hover"
            onClick={() => {
              const id = draft.id;
              if (id) updateBank((b) => removeBankGroup(b, id));
              onChange('');
              close();
            }}
          />
        )}
      </div>
    );
  }

  if (groups.length === 0 && !updateBank) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-end gap-1">
      {groups.length > 0 && (
        <Select
          anchor={anchors.select}
          label={t('commentBank.group', 'Group')}
          size="sm"
          value={value}
          onChange={onChange}
          options={[
            { value: '', label: t('commentBank.noGroup', 'No group') },
            ...groups.map((g) => ({ value: g.id, label: g.name })),
          ]}
        />
      )}
      {updateBank && current && (
        <IconButton
          {...anchors.edit}
          icon={<Pencil className="h-3.5 w-3.5" />}
          label={t('commentBank.editGroup', {
            defaultValue: 'Edit group {{name}}',
            name: current.name,
          })}
          size="sm"
          variant="ghost"
          onClick={() => setDraft({ id: current.id, name: current.name })}
        />
      )}
      {updateBank && (
        <Button
          {...anchors.add}
          variant="quiet"
          size="xs"
          textCase="sentence"
          icon={<Plus className="h-3.5 w-3.5" aria-hidden />}
          disabled={full}
          title={
            full
              ? t('commentBank.groupsFull', {
                  defaultValue: '{{max}} group limit reached.',
                  max: COMMENT_BANK_MAX_GROUPS,
                })
              : undefined
          }
          onClick={() => setDraft({ id: null, name: '' })}
          className="mb-1"
        >
          {t('commentBank.newGroup', 'New group')}
        </Button>
      )}
    </div>
  );
};
