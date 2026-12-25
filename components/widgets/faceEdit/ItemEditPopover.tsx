import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { AnchoredPanel } from '@/components/common/Popover';
import { Button } from '@/components/common/Button';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { isImeComposing } from '@/utils/imeComposing';

interface ItemEditPopoverProps<Draft> {
  label: string;
  anchorRef: React.RefObject<HTMLElement | null>;
  initial: Draft;
  isValid?: (draft: Draft) => boolean;
  onSave: (draft: Draft) => void;
  onClose: () => void;
  onDelete?: () => void;
  doneAnchor?: TourAnchorAttrs;
  deleteAnchor?: TourAnchorAttrs;
  children: (field: {
    draft: Draft;
    set: (fields: Partial<Draft>) => void;
    showErrors: boolean;
    firstFieldRef: React.RefObject<HTMLInputElement | null>;
  }) => React.ReactNode;
}

export const ItemEditPopover = <Draft extends object>({
  label,
  anchorRef,
  initial,
  isValid,
  onSave,
  onClose,
  onDelete,
  doneAnchor,
  deleteAnchor,
  children,
}: ItemEditPopoverProps<Draft>) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const [showErrors, setShowErrors] = useState(false);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const settledRef = useRef(false);

  const settle = (save: boolean) => {
    if (settledRef.current) return;
    settledRef.current = true;
    if (save) onSave(draft);
    onClose();
  };

  const submit = () => {
    if (isValid && !isValid(draft)) {
      setShowErrors(true);
      return;
    }
    settle(true);
    anchorRef.current?.focus();
  };

  return (
    <AnchoredPanel
      label={label}
      anchorRef={anchorRef}
      onClose={() => settle(true)}
      initialFocusRef={firstFieldRef}
      align="start"
      width={300}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        onKeyDown={(e) => {
          if (isImeComposing(e)) {
            if (e.key === 'Enter') e.preventDefault();
            return;
          }
          if (e.key === 'Escape') settle(false);
        }}
      >
        {children({
          draft,
          set: (fields) => setDraft((prev) => ({ ...prev, ...fields })),
          showErrors,
          firstFieldRef,
        })}
        <div className="flex items-center justify-between gap-2">
          {onDelete ? (
            <Button
              type="button"
              variant="ghost-danger"
              size="sm"
              textCase="sentence"
              icon={<Trash2 aria-hidden="true" className="h-4 w-4" />}
              onClick={() => {
                settle(false);
                onDelete();
              }}
              {...deleteAnchor}
            >
              {t('widgets.faceEdit.delete')}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" size="sm" textCase="sentence" {...doneAnchor}>
            {t('common.done')}
          </Button>
        </div>
      </form>
    </AnchoredPanel>
  );
};
