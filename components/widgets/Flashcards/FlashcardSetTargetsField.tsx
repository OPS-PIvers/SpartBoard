import React, { useId, useState } from 'react';
import type { QuestionTargetTag } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { TargetPicker } from '@/components/quiz/targets/TargetPicker';
import {
  MetaChevron,
  MetaItem,
  metaValueClass,
} from '@/components/common/MetaField';

interface FlashcardSetTargetsFieldProps {
  targets: QuestionTargetTag[] | undefined;
  onChange: (targets: QuestionTargetTag[] | undefined) => void;
}

export const FlashcardSetTargetsField: React.FC<
  FlashcardSetTargetsFieldProps
> = ({ targets, onChange }) => {
  const id = useId();
  const [pickerOpen, setPickerOpen] = useState(false);
  const tags = targets ?? [];
  return (
    <>
      <MetaItem label="Learning targets" htmlFor={id}>
        <button
          id={id}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen(true)}
          title={tags.map((t) => t.label).join('\n') || undefined}
          className={`${metaValueClass} max-w-full px-2`}
          {...tourAttr('targets.field')}
        >
          <span
            className={`min-w-0 truncate ${tags.length ? '' : 'text-slate-500'}`}
          >
            {tags.length
              ? tags.map((t) => t.code ?? t.label).join(', ')
              : 'None'}
          </span>
          <MetaChevron />
        </button>
      </MetaItem>
      {pickerOpen && (
        <TargetPicker
          open
          initial={tags}
          onApply={(next) => {
            onChange(next.length ? next : undefined);
            setPickerOpen(false);
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </>
  );
};
