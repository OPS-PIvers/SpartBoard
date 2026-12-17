// One Comment bank comment's fields (name, text, color, group), shared by the Library page and the grader picker.
import React, { useState } from 'react';
import { Check } from 'lucide-react';
import {
  COMMENT_BANK_NAME_MAX,
  COMMENT_BANK_TEXT_MAX,
  type CommentBankGroup,
  type CommentBankItem,
} from '@/types';
import { tourFieldAttr, type TourAnchorId } from '@/config/tourAnchors';
import {
  ANNOTATION_COLORS,
  ANNOTATION_SWATCH_CLS,
} from '@/utils/annotationColors';
import { Select } from '@/components/common/Select';
import { TextAreaField, TextField } from '@/components/common/TextField';
import { SectionLabel } from '@/components/common/SectionLabel';

const COLOR_NAMES = {
  yellow: 'Yellow',
  green: 'Green',
  pink: 'Pink',
  blue: 'Blue',
} as const;

export interface CommentBankFieldAnchors {
  name: TourAnchorId;
  text: TourAnchorId;
  /** Keyed by color, or `none`. */
  color: TourAnchorId;
  group: TourAnchorId;
}

/** Edits one comment in place; name and text save when the field loses focus. */
export const CommentBankItemFields: React.FC<{
  item: CommentBankItem;
  groups: CommentBankGroup[];
  onChange: (patch: Partial<Omit<CommentBankItem, 'id'>>) => void;
  anchors: CommentBankFieldAnchors;
  widgetType: string;
  rowKey: string;
  autoFocusName?: boolean;
}> = ({
  item,
  groups,
  onChange,
  anchors,
  widgetType,
  rowKey,
  autoFocusName = false,
}) => {
  const [name, setName] = useState(item.name);
  const [text, setText] = useState(item.text ?? '');
  return (
    <div className="flex flex-col gap-3">
      <TextField
        anchor={tourFieldAttr(anchors.name, widgetType, rowKey)}
        label="Name"
        size="sm"
        value={name}
        maxLength={COMMENT_BANK_NAME_MAX}
        autoFocus={autoFocusName}
        onChange={setName}
        onBlur={() => (name.trim() ? onChange({ name }) : setName(item.name))}
      />
      <TextAreaField
        anchor={tourFieldAttr(anchors.text, widgetType, rowKey)}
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
              {...tourFieldAttr(anchors.color, widgetType, 'none')}
              aria-pressed={!item.color}
              aria-label="No color"
              title="No color"
              onClick={() => onChange({ color: undefined })}
              className={`relative touch-target-expand flex h-7 w-7 items-center justify-center rounded-full bg-white ${
                !item.color ? 'ring-2 ring-slate-800' : 'ring-1 ring-slate-300'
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
                {...tourFieldAttr(anchors.color, widgetType, c)}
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
                  <Check className="h-3.5 w-3.5 text-slate-900" aria-hidden />
                )}
              </button>
            ))}
          </div>
        </div>
        {groups.length > 0 && (
          <Select
            anchor={tourFieldAttr(anchors.group, widgetType, rowKey)}
            label="Group"
            size="sm"
            value={item.groupId ?? ''}
            onChange={(groupId) => onChange({ groupId: groupId || undefined })}
            options={[
              { value: '', label: 'No group' },
              ...groups.map((g) => ({ value: g.id, label: g.name })),
            ]}
          />
        )}
      </div>
    </div>
  );
};
