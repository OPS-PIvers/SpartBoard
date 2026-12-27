import React, { useContext, useId } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { useDroppable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { Check, Folder, FolderPlus, GripVertical } from 'lucide-react';
import { Z_INDEX } from '@/config/zIndex';
import { LibraryGridLockContext } from './LibraryGridLockContext';
import {
  LibraryRowWidthContext,
  ROW_TIGHT_BELOW_PX,
  ROW_TWO_ACTIONS_TIGHT_BELOW_PX,
  useCompactListRow,
} from './LibraryRowWidthContext';
import { useLibraryFolderView } from './LibraryFolderViewContext';
import { useLibraryDrag } from './LibraryDragContext';
import { itemMergeDroppableId } from './folderDropTargets';
import { openOnEnter } from '@/components/common/openOnEnter';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from './libraryMenuProps';
import { isExceptionTone } from './isExceptionTone';
import { useLibraryPageChrome } from './LibraryPageChromeContext';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import type {
  LibraryBadge,
  LibraryIconAction,
  LibraryItemCardProps,
} from './types';

const BADGE_TONE_STYLES = {
  warn: {
    bg: 'bg-amber-100',
    fg: 'text-amber-700',
    hoverBg: 'hover:bg-amber-200',
  },
  danger: {
    bg: 'bg-brand-red-lighter/40',
    fg: 'text-brand-red-dark',
    hoverBg: 'hover:bg-brand-red-lighter/60',
  },
} as const;

const IconActionButton: React.FC<{
  action: LibraryIconAction;
  tourAttrs?: Record<string, string>;
}> = ({ action, tourAttrs }) => {
  const Icon = action.icon;
  const isPrimary = action.tone === 'primary';
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (!action.disabled) action.onClick();
      }}
      disabled={action.disabled}
      title={action.disabled ? action.disabledReason : action.label}
      aria-label={action.label}
      {...(action.anchor ?? tourAttrs)}
      className={`inline-flex shrink-0 items-center justify-center rounded-xl shadow-xs transition-all enabled:active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 ${
        isPrimary
          ? 'bg-brand-blue-primary text-white enabled:hover:bg-brand-blue-dark'
          : 'border border-slate-200 bg-white text-slate-600 enabled:hover:border-brand-blue-primary/40 enabled:hover:bg-brand-blue-lighter/30 enabled:hover:text-brand-blue-dark'
      }`}
      style={{
        width: 'min(34px, 9.5cqmin)',
        height: 'min(34px, 9.5cqmin)',
      }}
    >
      <Icon
        style={{
          width: 'min(16px, 4.5cqmin)',
          height: 'min(16px, 4.5cqmin)',
        }}
      />
    </button>
  );
};

const BadgeChip: React.FC<{ badge: LibraryBadge }> = ({ badge }) => {
  const exception = isExceptionTone(badge.tone)
    ? BADGE_TONE_STYLES[badge.tone === 'danger' ? 'danger' : 'warn']
    : null;
  const Icon = badge.icon;
  const baseClasses = exception
    ? `inline-flex items-center whitespace-nowrap rounded-full font-bold uppercase tracking-wider ${exception.bg} ${exception.fg}`
    : 'inline-flex items-center whitespace-nowrap rounded-sm font-medium';
  const baseStyle: React.CSSProperties = {
    fontSize: exception
      ? 'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))'
      : 'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
    paddingInline: exception ? 'min(8px, 2.5cqmin)' : undefined,
    paddingBlock: 'min(2px, 0.6cqmin)',
    gap: 'min(4px, 1.2cqmin)',
  };
  const inner = (
    <>
      {badge.dot && badge.tone === 'success' && (
        <span
          className="shrink-0 rounded-full bg-emerald-500"
          style={{
            width: 'min(8px, 2.4cqmin)',
            height: 'min(8px, 2.4cqmin)',
          }}
          aria-hidden="true"
        />
      )}
      {Icon && (
        <Icon
          className="shrink-0"
          style={{
            width: 'min(12px, 4cqmin)',
            height: 'min(12px, 4cqmin)',
          }}
        />
      )}
      {badge.label}
    </>
  );

  if (badge.onClick || badge.disabled) {
    const handler = badge.onClick;
    const accessibleLabel = badge.actionLabel ?? badge.label;
    const restingColor = exception
      ? ''
      : badge.disabled
        ? 'text-slate-500'
        : 'text-brand-blue-primary';
    const interactiveClasses = badge.disabled
      ? 'cursor-default'
      : `${exception ? `${exception.hoverBg} active:scale-95` : 'underline-offset-2 hover:underline'} cursor-pointer transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-1`;
    return (
      <button
        type="button"
        disabled={badge.disabled}
        onClick={
          handler
            ? (e) => {
                e.stopPropagation();
                handler();
              }
            : undefined
        }
        title={accessibleLabel}
        aria-label={accessibleLabel}
        {...tourAttr('library-shell.card-badge')}
        className={`${baseClasses} ${restingColor} ${interactiveClasses}`}
        style={baseStyle}
      >
        {inner}
      </button>
    );
  }

  return (
    <span
      className={`${baseClasses} ${exception ? '' : 'text-slate-500'}`}
      style={baseStyle}
    >
      {inner}
    </span>
  );
};

const FolderPathLabel: React.FC<{ label: string }> = ({ label }) => (
  <span
    className="inline-flex items-center font-medium text-slate-500 wrap-break-word"
    style={{
      fontSize: 'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
      paddingBlock: 'min(2px, 0.6cqmin)',
      gap: 'min(4px, 1.2cqmin)',
    }}
  >
    <Folder
      aria-hidden
      className="shrink-0"
      style={{ width: 'min(12px, 4cqmin)', height: 'min(12px, 4cqmin)' }}
    />
    {label}
  </span>
);

interface CardBodyProps<TMeta> extends LibraryItemCardProps<TMeta> {
  dragHandle?: React.ReactNode;
  isDragging?: boolean;
  dropTarget?: boolean;
  titleOpens?: boolean;
}

const cardTitle = (title: unknown): string =>
  (typeof title === 'string' ? title.trim() : '') || 'Untitled';

function CardBody<TMeta>(props: CardBodyProps<TMeta>) {
  const {
    title,
    subtitle,
    thumbnail,
    badges,
    primaryAction,
    secondaryPrimaryAction,
    iconActions,
    secondaryActions,
    onClick,
    viewMode = 'grid',
    dragHandle,
    isDragOverlay,
    isDragging,
    dropTarget,
    selectionMode,
    selected,
    onSelectionToggle,
    tourIndex,
    tourWidgetType,
    titleOpens,
  } = props;
  const displayTitle = cardTitle(title);
  const openFromTitle = titleOpens && !selectionMode ? onClick : undefined;

  const folderPathLabel = useLibraryFolderView()?.pathByItemId.get(props.id);
  const PrimaryIcon = primaryAction?.icon;
  const SecondaryPrimaryIcon = secondaryPrimaryAction?.icon;
  const isList = viewMode === 'list';
  const rowWidth = useContext(LibraryRowWidthContext);
  const rowCompact = useCompactListRow(isList);
  const wrapText = useLibraryPageChrome() != null;
  const phoneRow = rowWidth != null && rowWidth < 480;
  const rowTight =
    !isList ||
    (rowWidth != null &&
      rowWidth <
        (secondaryPrimaryAction
          ? ROW_TWO_ACTIONS_TIGHT_BELOW_PX
          : ROW_TIGHT_BELOW_PX));
  const tourRowKey = tourIndex != null ? `row-${tourIndex + 1}` : undefined;
  const tourWidgetTypeResolved = tourWidgetType ?? 'library';

  const handleBodyClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a, [role="menu"]')) return;
    if (selectionMode) {
      onSelectionToggle?.();
      return;
    }
    if (e.detail > 1) return;
    onClick?.();
  };

  return (
    <div
      onClick={(onClick ?? selectionMode) ? handleBodyClick : undefined}
      {...(tourRowKey
        ? tourFieldAttr(
            'library-shell.card-open',
            tourWidgetTypeResolved,
            tourRowKey
          )
        : {})}
      className={[
        'group relative flex text-slate-700',
        isList
          ? 'flex-row items-center transition-colors'
          : 'flex-col rounded-2xl border shadow-xs transition-shadow hover:shadow-md',
        selectionMode && selected
          ? `${isList ? '' : 'border-brand-blue-primary/60 '}bg-brand-blue-lighter/30 hover:bg-brand-blue-lighter/40 ring-2 ring-inset ring-brand-blue-primary/30`
          : isList
            ? 'bg-white hover:bg-slate-50'
            : 'border-brand-gray-lighter bg-white hover:bg-brand-blue-lighter/10',
        (onClick ?? selectionMode) && 'cursor-pointer',
        isDragging && 'opacity-50',
        dropTarget &&
          'bg-brand-blue-lighter/40 ring-2 ring-inset ring-brand-blue-primary',
        isDragOverlay &&
          'pointer-events-none rounded-lg bg-white shadow-lg ring-2 ring-brand-blue-primary/30',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        gap: isList ? 'min(10px, 2.5cqmin)' : 'min(12px, 3cqmin)',
        padding: isList
          ? 'min(8px, 2cqmin) min(10px, 2.5cqmin)'
          : 'min(14px, 3cqmin)',
      }}
      aria-hidden={isDragOverlay}
    >
      {/* Selection checkbox (left edge, rendered before drag handle) */}
      {selectionMode && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectionToggle?.();
          }}
          role="checkbox"
          aria-checked={!!selected}
          aria-label={
            selected ? `Deselect ${displayTitle}` : `Select ${displayTitle}`
          }
          {...(tourRowKey
            ? tourFieldAttr(
                'library-shell.select-item',
                tourWidgetTypeResolved,
                tourRowKey
              )
            : {})}
          className={`flex shrink-0 items-center justify-center rounded-md border-2 transition-colors ${
            selected
              ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
              : 'border-slate-300 bg-white hover:border-brand-blue-primary/70'
          }`}
          style={{
            width: 'min(20px, 5.5cqmin)',
            height: 'min(20px, 5.5cqmin)',
          }}
        >
          {selected && (
            <Check
              style={{
                width: 'min(14px, 4cqmin)',
                height: 'min(14px, 4cqmin)',
              }}
              strokeWidth={3}
            />
          )}
        </button>
      )}

      {/* Drag handle (left edge) — hidden in selection mode */}
      {!selectionMode && !rowCompact && !wrapText && dragHandle}

      {/* Thumbnail */}
      {thumbnail && (
        <div
          className="flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-50/60"
          style={
            isList
              ? {
                  width: 'min(48px, 13cqmin)',
                  height: 'min(48px, 13cqmin)',
                }
              : {
                  width: '100%',
                  height: 'min(96px, 26cqmin)',
                }
          }
        >
          {thumbnail}
        </div>
      )}

      {/* Main body */}
      <div
        className="flex min-w-0 flex-1 flex-col"
        style={{ gap: 'min(4px, 1cqmin)' }}
      >
        <h3
          className={`${wrapText ? 'wrap-break-word' : 'truncate'} font-black text-slate-800`}
          style={{
            fontSize: isList
              ? 'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))'
              : 'calc(min(15px, 4.8cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {openFromTitle ? (
            // no-tour-anchor: the card's library-shell.card-open anchor already points at this row
            <button
              type="button"
              onClick={(e) => {
                if (e.detail <= 1) openFromTitle();
              }}
              className={`max-w-full text-left font-black rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 ${wrapText ? 'wrap-break-word' : 'truncate'}`}
            >
              {displayTitle}
            </button>
          ) : (
            displayTitle
          )}
        </h3>
        {subtitle && (
          <div
            className={`${wrapText ? 'wrap-break-word' : 'truncate'} font-medium text-slate-500`}
            style={{
              fontSize:
                'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {subtitle}
          </div>
        )}
        {((badges?.length ?? 0) > 0 || folderPathLabel != null) && (
          <div
            className="flex flex-wrap items-center"
            style={{
              columnGap: 'min(10px, 2.5cqmin)',
              rowGap: 'min(4px, 1cqmin)',
            }}
          >
            {folderPathLabel && <FolderPathLabel label={folderPathLabel} />}
            {badges?.map((b, i) => (
              <BadgeChip key={`${b.label}-${i}`} badge={b} />
            ))}
          </div>
        )}
      </div>

      {/* Actions (right side) */}
      <div
        className={`flex shrink-0 items-center ${isList ? '' : 'self-end'}`}
        style={{ gap: 'min(6px, 1.5cqmin)' }}
      >
        {iconActions?.map((action, ai) => (
          <IconActionButton
            key={action.id}
            action={action}
            tourAttrs={
              tourRowKey
                ? tourFieldAttr(
                    'library-shell.card-icon-action',
                    tourWidgetTypeResolved,
                    `${tourRowKey}-action-${ai + 1}`
                  )
                : undefined
            }
          />
        ))}
        {secondaryPrimaryAction && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (!secondaryPrimaryAction.disabled)
                secondaryPrimaryAction.onClick();
            }}
            disabled={secondaryPrimaryAction.disabled}
            title={
              secondaryPrimaryAction.disabled
                ? secondaryPrimaryAction.disabledReason
                : secondaryPrimaryAction.label
            }
            aria-label={secondaryPrimaryAction.label}
            {...(tourRowKey
              ? tourFieldAttr(
                  'library-shell.card-secondary-action',
                  tourWidgetTypeResolved,
                  tourRowKey
                )
              : {})}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-brand-blue-primary/30 bg-white font-bold text-brand-blue-dark shadow-xs transition-all hover:bg-brand-blue-lighter/30 hover:border-brand-blue-primary/60 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              paddingInline: 'min(14px, 3.2cqmin)',
              paddingBlock: 'min(6px, 1.6cqmin)',
              fontSize:
                'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {SecondaryPrimaryIcon && (
              <SecondaryPrimaryIcon
                style={{
                  width: 'min(14px, 4cqmin)',
                  height: 'min(14px, 4cqmin)',
                }}
              />
            )}
            {!rowTight && <span>{secondaryPrimaryAction.label}</span>}
          </button>
        )}
        {primaryAction && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (!primaryAction.disabled) primaryAction.onClick();
            }}
            disabled={primaryAction.disabled}
            title={
              primaryAction.disabled
                ? primaryAction.disabledReason
                : primaryAction.label
            }
            aria-label={primaryAction.label}
            {...(tourRowKey
              ? tourFieldAttr(
                  'library-shell.card-primary-action',
                  tourWidgetTypeResolved,
                  tourRowKey
                )
              : (primaryAction.anchor ?? {}))}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-brand-blue-lighter font-semibold text-brand-blue-dark transition-colors hover:bg-brand-blue-primary/15 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-brand-blue-lighter"
            style={{
              paddingInline: 'min(14px, 3.2cqmin)',
              paddingBlock: 'min(6px, 1.6cqmin)',
              fontSize:
                'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {PrimaryIcon && (
              <PrimaryIcon
                style={{
                  width: 'min(14px, 4cqmin)',
                  height: 'min(14px, 4cqmin)',
                }}
              />
            )}
            {/* Goes icon-only on narrow rows; a second CTA beside it collapses sooner. */}
            {!(secondaryPrimaryAction ? rowTight : rowCompact) &&
              !(wrapText && phoneRow) && <span>{primaryAction.label}</span>}
          </button>
        )}
        {secondaryActions && secondaryActions.length > 0 && (
          <OverflowMenu
            items={secondaryActions}
            {...libraryMenuProps({
              rowKey: tourRowKey,
              widgetType: tourWidgetTypeResolved,
            })}
          />
        )}
      </div>
    </div>
  );
}

export function LibraryItemCard<TMeta = unknown>(
  props: LibraryItemCardProps<TMeta>
) {
  const { sortable = true, isDragOverlay = false, selectionMode } = props;
  const lockState = useContext(LibraryGridLockContext);

  const dragEnabled = useLibraryDrag().enabled;
  const canSort =
    sortable &&
    !isDragOverlay &&
    !lockState.dragDisabled &&
    (!selectionMode || dragEnabled);

  if (!canSort) {
    return <CardBody {...props} titleOpens={!isDragOverlay} />;
  }

  return <SortableCard {...props} lockedReason={lockState.reason} />;
}

interface SortableCardProps<TMeta> extends LibraryItemCardProps<TMeta> {
  lockedReason?: string;
}

function SortableCard<TMeta>(props: SortableCardProps<TMeta>) {
  const { id, lockedReason } = props;
  const drag = useLibraryDrag();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id,
    disabled: lockedReason
      ? drag.enabled
        ? { draggable: false, droppable: true }
        : true
      : false,
  });
  const { setNodeRef: setMergeRef } = useDroppable({
    id: itemMergeDroppableId(id),
    data: { type: 'item-merge', itemId: id },
    disabled: !drag.canCreateFolder,
  });
  const setRefs = (node: HTMLElement | null) => {
    setNodeRef(node);
    setActivatorNodeRef(node);
    setMergeRef(node);
  };
  const dragHintId = useId();
  const armed = drag.armedItemId === id;
  const travelling = drag.draggingIds.size > 1 && drag.draggingIds.has(id);
  const dragBlocked = Boolean(lockedReason) && !drag.enabled;

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? Z_INDEX.itemDragging : undefined,
    touchAction: 'none',
  };

  const dragHandle = (
    <div
      aria-hidden="true"
      title={lockedReason ?? 'Drag to reorder'}
      className={`pointer-events-none flex h-8 w-6 shrink-0 items-center justify-center rounded-lg text-slate-300 opacity-0 transition-opacity ${
        lockedReason ? 'group-hover:opacity-40' : 'group-hover:opacity-100'
      }`}
    >
      <GripVertical className="h-4 w-4" />
    </div>
  );

  const dragHint = lockedReason ?? 'Drag to reorder';
  const open = props.selectionMode ? props.onSelectionToggle : props.onClick;
  return (
    <div
      ref={setRefs}
      style={style}
      {...attributes}
      {...listeners}
      {...(open && { onKeyDown: openOnEnter(open, listeners, isDragging) })}
      aria-label={cardTitle(props.title)}
      aria-describedby={[attributes['aria-describedby'], dragHintId]
        .filter(Boolean)
        .join(' ')}
      aria-disabled={dragBlocked || undefined}
      className={[
        'relative',
        dragBlocked ? '' : 'cursor-grab active:cursor-grabbing',
        travelling && !isDragging ? 'opacity-40' : '',
      ].join(' ')}
    >
      <span id={dragHintId} hidden>
        {dragHint}
      </span>
      <CardBody
        {...props}
        dragHandle={dragHandle}
        isDragging={isDragging}
        dropTarget={armed}
      />
      {armed && (
        <span
          className="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center rounded-full bg-brand-blue-primary font-bold text-white shadow-md"
          style={{
            gap: 'min(4px, 1.2cqmin)',
            fontSize: 'calc(min(12px, 3.8cqmin) * var(--widget-text-scale, 1))',
            paddingInline: 'min(10px, 3cqmin)',
            paddingBlock: 'min(4px, 1.2cqmin)',
          }}
          data-testid="library-create-folder-pill"
        >
          <FolderPlus
            aria-hidden
            style={{ width: 'min(14px, 4cqmin)', height: 'min(14px, 4cqmin)' }}
          />
          Create folder
        </span>
      )}
    </div>
  );
}
