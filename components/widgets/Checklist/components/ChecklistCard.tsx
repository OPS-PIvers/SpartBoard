import React, { useLayoutEffect, useRef, useState } from 'react';
import { Circle, CheckCircle2, Link2, Pencil, Trash2 } from 'lucide-react';
import { hexToRgba } from '@/utils/styles';
import type { LinkTarget, TaskLink } from '@/types';
import { splitLinkedText } from '@/components/common/links/linkTargets';

interface ChecklistCardProps {
  id: string;
  label: string;
  isCompleted: boolean;
  onToggle: (id: string) => void;
  textSize: string;
  iconSize: string;
  cardPadding: string;
  cardGap: string;
  cardColor: string;
  cardOpacity: number;
  fontColor: string;
  lines?: boolean;
  first?: boolean;
  /** Shows every line of the label; the row grows to fit. */
  wrap?: boolean;
  /** Shows the row's edit button; omitted when the face can't edit tasks. */
  onEdit?: (id: string) => void;
  editing?: boolean;
  /** Ends editing with the typed text; empty text removes the task. */
  onCommit?: (id: string, text: string, viaKeyboard: boolean) => void;
  onCancel?: (id: string, viaKeyboard: boolean) => void;
  onDelete?: (id: string, viaKeyboard: boolean) => void;
  /** Linked words in the label; shown only when `onOpenLink` is set. */
  links?: TaskLink[];
  onOpenLink?: (target: LinkTarget) => void;
  linkTitle?: (target: LinkTarget) => string;
  /** Shows the Add link button while editing; gets the typed text and the selected words. */
  onLink?: (id: string, text: string, selected: string, caret: number) => void;
}

const lineClamp: React.CSSProperties = {
  display: '-webkit-box',
  WebkitLineClamp: 3,
  WebkitBoxOrient: 'vertical',
  // Whole lines only, and always one, so a short card never cuts or hides its label.
  maxHeight: 'max(1.375em, round(down, 100%, 1.375em))',
  overflow: 'hidden',
  wordBreak: 'break-word',
};

const EditingRow: React.FC<{
  id: string;
  initial: string;
  fontSize: string;
  color: string;
  statusIcon: React.ReactNode;
  cardGap: string;
  cardPadding: string;
  actionClass: string;
  actionStyle: React.CSSProperties;
  actionSize: string;
  onCommit: (id: string, text: string, viaKeyboard: boolean) => void;
  onCancel: (id: string, viaKeyboard: boolean) => void;
  onDelete?: (id: string, viaKeyboard: boolean) => void;
  onLink?: (id: string, text: string, selected: string, caret: number) => void;
}> = ({
  id,
  initial,
  fontSize,
  color,
  statusIcon,
  cardGap,
  cardPadding,
  actionClass,
  actionStyle,
  actionSize,
  onCommit,
  onCancel,
  onDelete,
  onLink,
}) => {
  const [draft, setDraft] = useState(initial);
  const done = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const finish = (
    kind: 'commit' | 'cancel' | 'delete' | 'link',
    viaKeyboard: boolean
  ) => {
    if (done.current) return;
    done.current = true;
    if (kind === 'cancel') onCancel(id, viaKeyboard);
    else if (kind === 'delete') onDelete?.(id, viaKeyboard);
    else if (kind === 'link') {
      const el = inputRef.current;
      const start = el?.selectionStart ?? draft.length;
      const end = el?.selectionEnd ?? start;
      onLink?.(id, draft, draft.slice(start, end), start);
    } else onCommit(id, draft, viaKeyboard);
  };
  return (
    <div
      className="flex flex-1 min-w-0 h-full items-center"
      // Focus moving between the text and Delete stays in edit mode.
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          finish('commit', false);
        }
      }}
    >
      <div
        className="flex flex-1 min-w-0 h-full items-center"
        style={{ gap: cardGap, padding: cardPadding }}
      >
        <div className="shrink-0">{statusIcon}</div>
        {/* no-tour-anchor: per-row task text; tours point at Add task */}
        <textarea
          ref={inputRef}
          rows={1}
          value={draft}
          maxLength={200}
          placeholder="Task"
          aria-label="Task"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              finish('commit', true);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              finish('cancel', true);
            }
          }}
          className="min-w-0 flex-1 resize-none bg-transparent font-bold leading-snug outline-none placeholder:text-slate-400"
          style={{
            fontSize,
            color,
            fieldSizing: 'content',
            maxHeight: '100%',
            overflowY: 'auto',
          }}
        />
      </div>
      {onLink && (
        <button
          type="button"
          // no-tour-anchor: per-row link while editing; tours point at Add task
          // Keeps the widget from taking focus, which would end editing first.
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => finish('link', e.detail === 0)}
          aria-label="Add link"
          title="Add link"
          className={`${actionClass} text-slate-400 hover:text-brand-blue-primary`}
          // Room so the enlarged tap areas of Add link and Delete don't overlap.
          style={{ ...actionStyle, marginRight: 16 }}
        >
          <Link2 style={{ width: actionSize, height: actionSize }} />
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          // no-tour-anchor: per-row delete while editing; tours point at Add task
          // Keeps the widget from taking focus, which would end editing first.
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => finish('delete', e.detail === 0)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              finish('cancel', true);
            }
          }}
          aria-label="Delete task"
          title="Delete task"
          className={`${actionClass} text-slate-400 hover:text-red-600`}
          style={actionStyle}
        >
          <Trash2 style={{ width: actionSize, height: actionSize }} />
        </button>
      )}
    </div>
  );
};

/** Linked words in a task: opens the link and never checks off the row. */
const TaskLinkText: React.FC<{
  text: string;
  target: LinkTarget;
  color: string;
  onOpen: (target: LinkTarget) => void;
  title?: string;
}> = ({ text, target, color, onOpen, title }) => (
  // no-tour-anchor: per-task link words; tours point at Add task
  <a
    href={target.kind === 'url' ? target.url : '#'}
    target={target.kind === 'url' ? '_blank' : undefined}
    rel="noopener noreferrer"
    title={title}
    onClick={(e) => {
      e.preventDefault();
      e.stopPropagation();
      onOpen(target);
    }}
    onKeyDown={(e) => {
      // Enter opens the link; it must not also check off the row.
      if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
      if (e.key === ' ') {
        e.preventDefault();
        onOpen(target);
      }
    }}
    onPointerDown={(e) => e.stopPropagation()}
    className="cursor-pointer underline decoration-2 underline-offset-[0.15em] hover:decoration-[3px] focus-visible:outline-2 focus-visible:outline-brand-blue-primary rounded-sm"
    style={{
      color,
      textDecorationColor: `color-mix(in srgb, ${color} 35%, #3b82f6)`,
    }}
  >
    {text}
  </a>
);

export const ChecklistCard = React.memo<ChecklistCardProps>(
  ({
    id,
    label,
    isCompleted,
    onToggle,
    textSize,
    iconSize,
    cardPadding,
    cardGap,
    cardColor,
    cardOpacity,
    fontColor,
    lines = false,
    first = false,
    wrap = false,
    onEdit,
    editing = false,
    onCommit,
    onCancel,
    onDelete,
    links,
    onOpenLink,
    linkTitle,
    onLink,
  }) => {
    const handleKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === ' ') e.preventDefault();
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        onToggle(id);
      }
    };

    // Use the user-selected card color. Completed items get a neutral gray tint.
    const bgColor = isCompleted
      ? hexToRgba('#cbd5e1', cardOpacity) // slate-300
      : hexToRgba(cardColor, cardOpacity);

    const borderColor = hexToRgba('#e2e8f0', cardOpacity); // slate-200
    const fontSize = `calc(${textSize} * var(--widget-text-scale, 1))`;
    const actionSize = `calc(${iconSize} * 0.6)`;
    const actionClass =
      'touch-target-expand shrink-0 rounded-full transition-colors hover:bg-slate-900/5';
    const actionStyle: React.CSSProperties = {
      padding: 'min(6px, 1.5cqmin)',
      marginRight: `calc(${cardGap} * 0.5)`,
    };

    const statusIcon = isCompleted ? (
      <CheckCircle2
        className="text-green-500"
        style={{ width: iconSize, height: iconSize }}
      />
    ) : (
      <Circle
        className="text-indigo-300"
        style={{ width: iconSize, height: iconSize }}
      />
    );

    return (
      <div
        className={`w-full h-full flex items-center select-none transition-all overflow-hidden ${lines ? '' : 'rounded-2xl border shadow-xs'} ${editing ? 'rounded-2xl ring-2 ring-inset ring-brand-blue-primary' : ''}`}
        style={
          lines
            ? {
                borderTop: first
                  ? undefined
                  : `1px solid color-mix(in srgb, ${fontColor} 14%, transparent)`,
              }
            : {
                backgroundColor: bgColor,
                borderColor: isCompleted
                  ? hexToRgba('#e2e8f0', cardOpacity * 0.5)
                  : borderColor,
              }
        }
      >
        {editing && onCommit && onCancel ? (
          <EditingRow
            id={id}
            initial={label}
            fontSize={fontSize}
            color={fontColor}
            statusIcon={statusIcon}
            cardGap={cardGap}
            cardPadding={cardPadding}
            actionClass={actionClass}
            actionStyle={actionStyle}
            actionSize={actionSize}
            onCommit={onCommit}
            onCancel={onCancel}
            onDelete={onDelete}
            onLink={onLink}
          />
        ) : (
          <>
            <div
              role="checkbox"
              aria-checked={isCompleted}
              tabIndex={0}
              onClick={() => onToggle(id)}
              onKeyDown={handleKeyDown}
              className={`flex flex-1 min-w-0 h-full items-center cursor-pointer ${lines ? '' : 'active:scale-[0.98]'}`}
              style={{ gap: cardGap, padding: cardPadding }}
            >
              <div className="shrink-0 transition-transform active:scale-90">
                {statusIcon}
              </div>
              <span
                className="font-bold leading-snug min-w-0 flex-1 text-left transition-all"
                style={{
                  fontSize,
                  color: isCompleted ? '#94a3b8' : fontColor,
                  textDecoration: isCompleted ? 'line-through' : 'none',
                  ...(wrap ? { wordBreak: 'break-word' } : lineClamp),
                }}
              >
                {onOpenLink && links?.length
                  ? splitLinkedText(label, links).map((part, i) =>
                      part.target ? (
                        <TaskLinkText
                          key={i}
                          text={part.text}
                          target={part.target}
                          color={isCompleted ? '#94a3b8' : fontColor}
                          onOpen={onOpenLink}
                          title={linkTitle?.(part.target)}
                        />
                      ) : (
                        part.text
                      )
                    )
                  : label}
              </span>
            </div>
            {onEdit && (
              <button
                type="button"
                // no-tour-anchor: per-row edit; tours point at Add task
                data-edit-task={id}
                onClick={() => onEdit(id)}
                aria-label={`Edit ${label || 'task'}`}
                title="Edit task"
                className={actionClass}
                style={{
                  ...actionStyle,
                  color: `color-mix(in srgb, ${fontColor} 45%, transparent)`,
                }}
              >
                <Pencil style={{ width: actionSize, height: actionSize }} />
              </button>
            )}
          </>
        )}
      </div>
    );
  }
);
ChecklistCard.displayName = 'ChecklistCard';
