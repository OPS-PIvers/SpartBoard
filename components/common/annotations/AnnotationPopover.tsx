import React, { useRef } from 'react';
import { useClickOutside } from '@/hooks/useClickOutside';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { TextAreaField } from '@/components/common/TextField';
import {
  ANNOTATION_COLORS,
  ANNOTATION_SWATCH_CLS,
  type AnnotationColor,
} from '@/utils/annotationColors';

/** Tour anchors each caller passes for its own surface. */
export interface AnnotationPopoverAnchors {
  color?: (color: AnnotationColor) => TourAnchorAttrs;
  note?: TourAnchorAttrs;
  edit?: TourAnchorAttrs;
  delete?: TourAnchorAttrs;
  close?: TourAnchorAttrs;
}

interface ShellProps {
  /** Accessible name of the popover. */
  label: string;
  /** Position classes and style from the caller (absolute or fixed). */
  className?: string;
  style?: React.CSSProperties;
  panelRef?: React.RefObject<HTMLDivElement | null>;
  /** Spread on the root, such as pointer handlers that keep a text selection alive. */
  rootProps?: React.HTMLAttributes<HTMLDivElement>;
  anchors?: AnnotationPopoverAnchors;
  /** Called on a press anywhere outside the popover. */
  onOutsideClick?: () => void;
}

export interface AnnotationEditorProps extends ShellProps {
  view: 'edit';
  /** Undefined until the highlight exists; picking a color then creates it. */
  color?: AnnotationColor;
  colors?: readonly AnnotationColor[];
  onColor: (color: AnnotationColor) => void;
  note: string;
  onNoteChange: (note: string) => void;
  onNoteFocus?: () => void;
  autoFocusNote?: boolean;
  noteMaxLength?: number;
  /** Shown once the highlight exists. */
  onDelete?: () => void;
  onClose: () => void;
  /** Extra icon buttons before Delete, such as Copy. */
  tools?: React.ReactNode;
  /** Shown between the colors and the note, such as rubric categories. */
  beforeNote?: React.ReactNode;
  /** Shown right under the note box, such as the Comment bank list. */
  belowNote?: React.ReactNode;
  /** Shown under the note, such as Add to response. */
  footer?: React.ReactNode;
  /** A small control in the note box's bottom-right corner, such as the Comment bank +. */
  noteCorner?: React.ReactNode;
  /** Replaces the whole editor in place, such as the Comment bank list. */
  panel?: React.ReactNode;
  /** Plain Enter saves and closes (Shift+Enter is a new line); otherwise Ctrl/Cmd+Enter does. */
  enterSaves?: boolean;
}

export interface AnnotationNoteViewProps extends ShellProps {
  view: 'note';
  note: string;
  /** Shown above the note, such as rubric category tags. */
  beforeNote?: React.ReactNode;
  onEdit: () => void;
  onDelete: () => void;
}

export type AnnotationPopoverProps =
  AnnotationEditorProps | AnnotationNoteViewProps;

/** The one highlight and note popover, shared by the Quiz grader and student stimuli. */
export const AnnotationPopover: React.FC<AnnotationPopoverProps> = (props) => {
  const { t } = useTranslation();
  const { label, className = '', style, panelRef, rootProps, anchors } = props;
  const ownRef = useRef<HTMLDivElement | null>(null);
  const rootRef = panelRef ?? ownRef;
  const outside = props.onOutsideClick;
  useClickOutside(rootRef, () => outside?.());

  const colorLabel = (c: AnnotationColor) =>
    ({
      yellow: t('highlightNotes.yellow', 'Yellow highlight'),
      green: t('highlightNotes.green', 'Green highlight'),
      pink: t('highlightNotes.pink', 'Pink highlight'),
      blue: t('highlightNotes.blue', 'Blue highlight'),
    })[c];

  let body: React.ReactNode;
  if (props.view === 'note') {
    body = (
      <div className="flex flex-col gap-3 p-3">
        {props.beforeNote}
        <p
          data-testid="annotation-note-text"
          className="max-h-60 overflow-y-auto whitespace-pre-wrap wrap-break-word text-base leading-relaxed text-slate-800"
        >
          {props.note}
        </p>
        <div className="flex items-center justify-end gap-2">
          <Button
            {...anchors?.edit}
            variant="outline"
            size="sm"
            textCase="sentence"
            icon={<Pencil className="h-4 w-4" aria-hidden />}
            onClick={props.onEdit}
          >
            {t('highlightNotes.edit', 'Edit')}
          </Button>
          <Button
            {...anchors?.delete}
            variant="ghost-danger"
            size="sm"
            textCase="sentence"
            icon={<Trash2 className="h-4 w-4" aria-hidden />}
            onClick={props.onDelete}
          >
            {t('highlightNotes.delete', 'Delete')}
          </Button>
        </div>
      </div>
    );
  } else {
    const {
      color,
      colors = ANNOTATION_COLORS,
      onColor,
      note,
      onNoteChange,
      onNoteFocus,
      autoFocusNote,
      noteMaxLength,
      onDelete,
      onClose,
      tools,
      beforeNote,
      belowNote,
      footer,
      noteCorner,
      panel,
      enterSaves = false,
    } = props;
    body = panel ?? (
      <div className="flex flex-col">
        <div className="flex flex-col gap-2 p-3 pb-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {colors.map((c) => {
                const active = color === c;
                return (
                  <button
                    {...anchors?.color?.(c)}
                    key={c}
                    type="button"
                    aria-label={colorLabel(c)}
                    aria-pressed={active}
                    title={colorLabel(c)}
                    onClick={() => onColor(c)}
                    className={`relative touch-target-expand flex h-8 w-8 items-center justify-center rounded-full transition-transform enabled:active:scale-95 [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue-primary ${
                      active
                        ? 'ring-2 ring-slate-800'
                        : 'ring-1 ring-black/15 hover:ring-2 hover:ring-slate-400'
                    } ${ANNOTATION_SWATCH_CLS[c]}`}
                  >
                    {active && (
                      <Check className="h-4 w-4 text-slate-900" aria-hidden />
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-0.5">
              {tools}
              {onDelete && (
                <IconButton
                  {...anchors?.delete}
                  icon={<Trash2 className="h-4 w-4" />}
                  label={t(
                    'highlightNotes.deleteHighlight',
                    'Delete highlight'
                  )}
                  variant="brand-danger-ghost"
                  size="sm"
                  onClick={onDelete}
                />
              )}
              <IconButton
                {...anchors?.close}
                icon={<X className="h-4 w-4" />}
                label={t('highlightNotes.close', 'Close')}
                size="sm"
                onClick={onClose}
              />
            </div>
          </div>
          {beforeNote}
        </div>
        <div className="relative border-t border-slate-100 px-1.5 py-1.5">
          <TextAreaField
            anchor={anchors?.note}
            variant="inline"
            label={t('highlightNotes.note', 'Note')}
            labelHidden
            placeholder={t('highlightNotes.notePlaceholder', 'Type a note')}
            value={note}
            maxLength={noteMaxLength}
            rows={3}
            autoFocus={autoFocusNote}
            onFocus={onNoteFocus}
            onChange={onNoteChange}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.nativeEvent.isComposing &&
                (enterSaves ? !e.shiftKey : e.ctrlKey || e.metaKey)
              ) {
                e.preventDefault();
                onClose();
              }
            }}
            resize="none"
            className={noteCorner ? 'pr-9' : undefined}
          />
          {noteCorner && (
            <div className="absolute right-3.5 bottom-3.5">{noteCorner}</div>
          )}
        </div>
        {belowNote && (
          <div className="border-t border-slate-100">{belowNote}</div>
        )}
        {footer && (
          <div className="border-t border-slate-100 px-3 py-2">{footer}</div>
        )}
      </div>
    );
  }

  return (
    <div
      {...rootProps}
      ref={rootRef}
      role="group"
      aria-label={label}
      data-testid="annotation-popover"
      style={style}
      className={`w-72 max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-2xl bg-white text-slate-800 shadow-lg ring-1 ring-black/10 ${className}`}
    >
      {body}
    </div>
  );
};
