import React, { useEffect, useState } from 'react';
import { Package, Palette, Plus, X } from 'lucide-react';
import type { NeedDoPutThenSectionId, NeedDoPutThenTile } from '@/types';
import { getNamedLucideIcon } from '@/utils/lucideIconMap';
import { tourAttr } from '@/config/tourAnchors';
import {
  DEFAULT_SECTION_TITLES,
  MAX_TITLE_LENGTH,
  type ResolvedSectionStyle,
} from './sections';
import { InlineIconMenu } from './InlineIconMenu';
import { ColumnMenu } from './ColumnMenu';
import { TILE_COLORS, addAnchor, newId, useFocusQueue } from './columnHelpers';
import { getContrastingTextColor } from '@/components/widgets/MaterialsWidget/constants';

const CONTROL_SIZE = '0.95em';

// Only scroll when rows overflow, since a scroller blocks touch drags on the window.
const useOverflow = (deps: unknown) => {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    if (!el) return;
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [el, deps]);
  return [setEl, overflows] as const;
};

interface ColumnShellProps {
  widgetId: string;
  widgetType: string;
  sectionId: NeedDoPutThenSectionId;
  style: ResolvedSectionStyle;
  editing: boolean;
  canClose: boolean;
  onClose: () => void;
  onTitleChange: (title: string) => void;
  onShowTitle: (show: boolean) => void;
  onColor: (hex: string | undefined) => void;
  note?: string;
  rowCount: number;
  divider: boolean;
  /** Last column: keep the close button clear of the corner resize grip. */
  last?: boolean;
  /** Column surface, such as its tint. */
  surface?: React.CSSProperties;
  headerSurface?: React.CSSProperties;
  /** Pinned under the rows, such as the Materials tray. */
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const ColumnShell: React.FC<ColumnShellProps> = ({
  widgetId,
  widgetType,
  sectionId,
  style,
  editing,
  canClose,
  onClose,
  onTitleChange,
  onShowTitle,
  onColor,
  note,
  rowCount,
  divider,
  last = false,
  surface,
  headerSurface,
  footer,
  children,
}) => {
  const [setScroller, overflows] = useOverflow(rowCount);
  const [menuAnchor, setMenuAnchor] = useState<DOMRect | null>(null);
  const showHeader = style.showTitle || editing;
  // Long titles shrink to fit a narrow column instead of clipping.
  const titleChars = Math.max(4, style.title.length);
  const reserve = editing ? (canClose ? 6.5 : 4.5) : 2;
  const titleSize = `min(1.05em, ${(100 / (titleChars * 0.68 + reserve)).toFixed(2)}cqi)`;
  return (
    <section
      data-testid={`ndpt-column-${sectionId}`}
      aria-label={style.title}
      className={`flex min-w-0 flex-1 flex-col ${divider ? 'border-l border-slate-900/10' : ''}`}
      style={{
        padding: '0 0.7em',
        gap: '0.35em',
        containerType: 'inline-size',
        ...surface,
      }}
    >
      {showHeader && (
        <header
          className="flex shrink-0 items-center"
          style={{
            gap: '0.3em',
            ...headerSurface,
            ...(last && editing && canClose && { paddingRight: 18 }),
          }}
        >
          {style.showTitle &&
            (editing ? (
              <input
                {...tourAttr(
                  'need-do-put-then.column-title',
                  widgetId,
                  widgetType
                )}
                value={style.rawTitle ?? style.title}
                onChange={(e) => onTitleChange(e.target.value)}
                onBlur={(e) => {
                  if (!e.target.value.trim()) onTitleChange('');
                }}
                placeholder={DEFAULT_SECTION_TITLES[sectionId]}
                maxLength={MAX_TITLE_LENGTH}
                aria-label="Column title"
                className="min-w-0 flex-1 bg-transparent font-bold outline-none focus:underline focus:decoration-slate-300 focus:underline-offset-4"
                style={{ color: style.accent, fontSize: titleSize }}
              />
            ) : (
              <h3
                className="min-w-0 flex-1 font-bold leading-tight wrap-break-word"
                style={{ color: style.accent, fontSize: titleSize }}
              >
                {style.title}
              </h3>
            ))}
          {!style.showTitle && <span className="flex-1" />}
          {editing && (
            <button
              type="button"
              {...tourAttr(
                'need-do-put-then.column-style',
                widgetId,
                widgetType
              )}
              onClick={(e) =>
                setMenuAnchor(e.currentTarget.getBoundingClientRect())
              }
              aria-label={`Edit ${style.title} column`}
              aria-expanded={menuAnchor !== null}
              title="Edit column"
              className="touch-target-expand shrink-0 rounded-full text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-slate-800"
              style={{ padding: '0.15em' }}
            >
              <Palette style={{ width: CONTROL_SIZE, height: CONTROL_SIZE }} />
            </button>
          )}
          {editing && canClose && (
            <button
              type="button"
              {...tourAttr(
                'need-do-put-then.column-close',
                widgetId,
                widgetType
              )}
              onClick={onClose}
              aria-label={`Hide ${style.title}`}
              title="Hide column"
              className="touch-target-expand shrink-0 rounded-full text-slate-400 transition-colors hover:bg-slate-900/5 hover:text-slate-700"
              style={{ padding: '0.15em' }}
            >
              <X style={{ width: CONTROL_SIZE, height: CONTROL_SIZE }} />
            </button>
          )}
        </header>
      )}
      {editing && menuAnchor && (
        <ColumnMenu
          anchor={menuAnchor}
          sectionId={sectionId}
          style={style}
          onTitle={onTitleChange}
          onShowTitle={onShowTitle}
          onColor={onColor}
          onClose={() => setMenuAnchor(null)}
        />
      )}
      {editing && note && (
        <p className="shrink-0 text-slate-500" style={{ fontSize: '0.7em' }}>
          {note}
        </p>
      )}
      <div
        ref={setScroller}
        className={`min-h-0 flex-1 no-scrollbar ${overflows ? 'overflow-y-auto' : 'overflow-hidden'}`}
      >
        {children}
      </div>
      {footer}
    </section>
  );
};

interface RowInputProps {
  value: string;
  placeholder: string;
  label: string;
  color: string;
  inputRef: (el: HTMLTextAreaElement | null) => void;
  onChange: (value: string) => void;
  onEnter: () => void;
  onBackspaceEmpty: () => void;
}

const RowInput: React.FC<RowInputProps> = ({
  value,
  placeholder,
  label,
  color,
  inputRef,
  onChange,
  onEnter,
  onBackspaceEmpty,
}) => (
  // no-tour-anchor: per-row text; tours point at the column's Add row
  <textarea
    ref={inputRef}
    rows={1}
    value={value}
    placeholder={placeholder}
    aria-label={label}
    onChange={(e) => onChange(e.target.value)}
    onKeyDown={(e) => {
      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
        e.preventDefault();
        onEnter();
      } else if (e.key === 'Backspace' && value === '') {
        e.preventDefault();
        onBackspaceEmpty();
      }
    }}
    className="min-w-0 flex-1 resize-none bg-transparent leading-snug outline-none placeholder:text-slate-400 focus:underline focus:decoration-slate-300 focus:underline-offset-4"
    style={{ color, fieldSizing: 'content' }}
  />
);

const RemoveButton: React.FC<{ label: string; onClick: () => void }> = ({
  label,
  onClick,
}) => (
  <button
    type="button"
    // no-tour-anchor: per-row remove; tours point at the column, not one row
    onClick={onClick}
    // Keep focus in the row so the button stays shown until the click lands.
    onPointerDown={(e) => e.preventDefault()}
    aria-label={label}
    className="touch-target-expand hidden shrink-0 rounded-full group-focus-within/row:block text-slate-400 transition-colors hover:bg-slate-900/5 hover:text-slate-700"
    style={{ padding: '0.1em' }}
  >
    <X style={{ width: '0.8em', height: '0.8em' }} />
  </button>
);

const AddRow: React.FC<{
  label: string;
  onClick: () => void;
  anchor: ReturnType<typeof tourAttr>;
}> = ({ label, onClick, anchor }) => (
  <button
    type="button"
    {...anchor}
    onClick={onClick}
    className="flex items-center text-slate-500 transition-colors hover:text-slate-800"
    style={{ gap: '0.35em', padding: '0.3em 0', fontSize: '0.85em' }}
  >
    <Plus style={{ width: '1em', height: '1em' }} />
    {label}
  </button>
);

interface TileListProps {
  widgetId: string;
  widgetType: string;
  sectionId: NeedDoPutThenSectionId;
  items: NeedDoPutThenTile[];
  editing: boolean;
  readOnlyItems: boolean;
  textColor: string;
  maxItems: number;
  onChange: (items: NeedDoPutThenTile[]) => void;
}

export const TileList: React.FC<TileListProps> = ({
  widgetId,
  widgetType,
  sectionId,
  items,
  editing,
  readOnlyItems,
  textColor,
  maxItems,
  onChange,
}) => {
  const { register, focus } = useFocusQueue();
  const [iconMenu, setIconMenu] = useState<{
    id: string;
    rect: DOMRect;
  } | null>(null);
  const canEdit = editing && !readOnlyItems;

  const update = (id: string, patch: Partial<NeedDoPutThenTile>) =>
    onChange(items.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const insertAfter = (index: number) => {
    if (items.length >= maxItems) return;
    const tile: NeedDoPutThenTile = {
      id: newId(),
      label: '',
      icon: 'Circle',
      color: TILE_COLORS[items.length % TILE_COLORS.length].hex,
    };
    onChange([...items.slice(0, index + 1), tile, ...items.slice(index + 1)]);
    focus(tile.id);
  };
  const remove = (index: number) => {
    const prev = items[index - 1];
    onChange(items.filter((_, i) => i !== index));
    if (prev) focus(prev.id);
  };

  return (
    <ul className="flex flex-col">
      {items.map((item, index) => {
        const Icon = getNamedLucideIcon(item.icon, Package);
        // Colored icon circles, as before the redesign.
        const badge = (
          <span
            aria-hidden
            className="flex shrink-0 items-center justify-center rounded-full"
            style={{
              width: '1.7em',
              height: '1.7em',
              background: item.color,
              color: getContrastingTextColor(item.color),
            }}
          >
            <Icon strokeWidth={2.5} style={{ width: '1em', height: '1em' }} />
          </span>
        );
        return (
          <li
            key={item.id}
            className="group/row flex items-center border-b border-slate-900/10 last:border-b-0"
            style={{ gap: '0.45em', padding: '0.25em 0', minHeight: '2.1em' }}
          >
            {canEdit ? (
              <button
                type="button"
                // no-tour-anchor: per-row icon; tours point at the column
                onClick={(e) =>
                  setIconMenu({
                    id: item.id,
                    rect: e.currentTarget.getBoundingClientRect(),
                  })
                }
                aria-label="Change icon and color"
                className="shrink-0 rounded-full hover:opacity-80"
              >
                {badge}
              </button>
            ) : (
              badge
            )}
            {canEdit ? (
              <>
                <RowInput
                  value={item.label}
                  placeholder="Item"
                  label={`Item ${index + 1}`}
                  color={textColor}
                  inputRef={register(item.id)}
                  onChange={(label) => update(item.id, { label })}
                  onEnter={() => insertAfter(index)}
                  onBackspaceEmpty={() => remove(index)}
                />
                <RemoveButton
                  label={`Remove ${item.label || `item ${index + 1}`}`}
                  onClick={() => remove(index)}
                />
              </>
            ) : (
              <span
                className="min-w-0 flex-1 leading-snug wrap-break-word"
                style={{ color: textColor }}
              >
                {item.label}
              </span>
            )}
          </li>
        );
      })}
      {canEdit && items.length < maxItems && (
        <li>
          <AddRow
            label="Add"
            onClick={() => insertAfter(items.length - 1)}
            anchor={addAnchor(sectionId, widgetId, widgetType)}
          />
        </li>
      )}
      {iconMenu && (
        <InlineIconMenu
          anchor={iconMenu.rect}
          current={items.find((t) => t.id === iconMenu.id)?.icon ?? ''}
          color={items.find((t) => t.id === iconMenu.id)?.color}
          onSelect={(icon) => update(iconMenu.id, { icon })}
          onColor={(color) => update(iconMenu.id, { color })}
          onClose={() => setIconMenu(null)}
        />
      )}
    </ul>
  );
};

interface StepListProps {
  widgetId: string;
  widgetType: string;
  steps: string[];
  editing: boolean;
  textColor: string;
  numberColor: string;
  maxSteps: number;
  onChange: (steps: string[]) => void;
}

export const StepList: React.FC<StepListProps> = ({
  widgetId,
  widgetType,
  steps,
  editing,
  textColor,
  numberColor,
  maxSteps,
  onChange,
}) => {
  const { register, focus } = useFocusQueue();
  const shown = editing
    ? steps.map((text, index) => ({ text, index }))
    : steps
        .map((text, index) => ({ text, index }))
        .filter((s) => s.text.trim() !== '');

  const insertAfter = (index: number) => {
    if (steps.length >= maxSteps) return;
    onChange([...steps.slice(0, index + 1), '', ...steps.slice(index + 1)]);
    focus(`step-${index + 1}`);
  };
  const remove = (index: number) => {
    onChange(steps.filter((_, i) => i !== index));
    if (index > 0) focus(`step-${index - 1}`);
  };

  return (
    <ol className="flex flex-col">
      {shown.map(({ text, index }, position) => (
        <li
          key={index}
          className="group/row flex items-baseline border-b border-slate-900/10 last:border-b-0"
          style={{ gap: '0.5em', padding: '0.3em 0', minHeight: '1.9em' }}
        >
          <span
            aria-hidden
            className="shrink-0 font-bold tabular-nums"
            style={{ color: numberColor, minWidth: '1em' }}
          >
            {position + 1}
          </span>
          {editing ? (
            <>
              <RowInput
                value={text}
                placeholder={`Step ${index + 1}`}
                label={`Step ${index + 1}`}
                color={textColor}
                inputRef={register(`step-${index}`)}
                onChange={(value) =>
                  onChange(steps.map((s, i) => (i === index ? value : s)))
                }
                onEnter={() => insertAfter(index)}
                onBackspaceEmpty={() => remove(index)}
              />
              <RemoveButton
                label={`Remove step ${index + 1}`}
                onClick={() => remove(index)}
              />
            </>
          ) : (
            <span
              className="min-w-0 flex-1 leading-snug wrap-break-word"
              style={{ color: textColor }}
            >
              {text}
            </span>
          )}
        </li>
      ))}
      {editing && steps.length < maxSteps && (
        <li>
          <AddRow
            label="Add step"
            onClick={() => insertAfter(steps.length - 1)}
            anchor={addAnchor('do', widgetId, widgetType)}
          />
        </li>
      )}
    </ol>
  );
};
