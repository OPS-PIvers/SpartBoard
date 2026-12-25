import { Button } from '@/components/common/Button';
import React from 'react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from './libraryMenuProps';
import type { AssignmentArchiveCardProps } from './types';
import { StatusBadge } from '../StatusBadge';
import { ExcludedStudentCount } from './ExcludedStudentCount';
import { isExceptionTone } from './isExceptionTone';

const ROW_OPEN_STRETCH =
  "after:absolute after:inset-0 after:rounded-lg after:content-['']";

const ROW_OPEN_INNER_CONTROLS =
  '[&_a]:relative [&_a]:z-10 [&_button]:relative [&_button]:z-10 [&_[title]]:relative [&_[title]]:z-10';

const titleStyle: React.CSSProperties = {
  fontSize: 'calc(min(14px, 4.2cqmin) * var(--widget-text-scale, 1))',
};

export function AssignmentArchiveCard<TAssignment>({
  assignment,
  mode,
  status,
  primaryAction,
  secondaryActions,
  meta,
  title,
  subtitle,
  tourIndex,
  tourWidgetType,
  onOpen,
}: AssignmentArchiveCardProps<TAssignment>): React.ReactElement {
  const needsAttention = isExceptionTone(status.tone);
  const isArchive = mode === 'archive';
  const showLiveDot = status.tone === 'success' && status.dot && !isArchive;
  const tourRowKey = tourIndex != null ? `row-${tourIndex + 1}` : undefined;
  const tourWidgetTypeResolved = tourWidgetType ?? 'library';

  const PrimaryIcon = primaryAction?.icon;

  const cardClass = isArchive
    ? 'opacity-70 hover:opacity-100'
    : 'hover:bg-white/60';

  const titleClass = isArchive ? 'text-slate-500' : 'text-brand-blue-dark';
  const metaClass = isArchive ? 'text-slate-500' : 'text-brand-blue-primary/60';

  return (
    <div
      className={`group ${onOpen ? 'relative cursor-pointer' : ''} rounded-lg border-b border-slate-200/60 last:border-b-0 transition-colors ${cardClass}`}
      style={{
        padding: 'min(10px, 2.2cqmin) min(12px, 2.6cqmin)',
      }}
    >
      <div className="flex items-center" style={{ gap: 'min(10px, 2.2cqmin)' }}>
        {/* Title + subtitle + meta */}
        <div className="flex-1 min-w-0">
          {onOpen ? (
            <button
              type="button"
              onClick={onOpen}
              {...(tourRowKey
                ? tourFieldAttr(
                    'library-shell.archive-open',
                    tourWidgetTypeResolved,
                    tourRowKey
                  )
                : {})}
              className={`block w-full max-w-full text-left font-bold rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 ${titleClass} ${ROW_OPEN_STRETCH}`}
              style={titleStyle}
              title={title}
            >
              <span className="relative z-20 block truncate">{title}</span>
            </button>
          ) : (
            <div
              className={`font-bold truncate ${titleClass}`}
              style={titleStyle}
              title={title}
            >
              {title}
            </div>
          )}
          {/* Meta items wrap to a new line instead of being clipped. */}
          <div
            className={`flex flex-wrap items-center mt-0.5 min-w-0 whitespace-nowrap ${metaClass} ${onOpen ? ROW_OPEN_INNER_CONTROLS : ''}`}
            style={{
              columnGap: 'min(8px, 2cqmin)',
              rowGap: 'min(2px, 0.5cqmin)',
              fontSize:
                'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {!needsAttention && (
              <span
                data-testid="assignment-status-text"
                className={`inline-flex items-center font-semibold ${isArchive ? '' : 'text-brand-blue-primary'}`}
                style={{ gap: 'min(4px, 1cqmin)' }}
              >
                {showLiveDot && (
                  <span
                    aria-hidden="true"
                    className="shrink-0 rounded-full bg-emerald-500"
                    style={{
                      width: 'min(8px, 2cqmin)',
                      height: 'min(8px, 2cqmin)',
                    }}
                  />
                )}
                {status.label}
              </span>
            )}
            {subtitle !== undefined && subtitle !== null && (
              <span className="font-semibold min-w-0 whitespace-normal [overflow-wrap:anywhere]">
                {subtitle}
              </span>
            )}
            {meta !== undefined && meta !== null && (
              <span className="contents">{meta}</span>
            )}
            <ExcludedStudentCount assignment={assignment} />
          </div>
        </div>

        {needsAttention && (
          <StatusBadge
            tone={status.tone === 'danger' ? 'danger' : 'warn'}
            scaled
            data-testid="assignment-status-badge"
          >
            {status.label}
          </StatusBadge>
        )}

        {/* Primary action — omitted on archived view-only cards where the
            link is dead and a Copy button would be misleading. The wrapper
            is `relative` so an optional badge can absolutely-position over
            the top-right corner without disturbing the button's own layout. */}
        {primaryAction && (
          <div
            className="relative z-10 shrink-0"
            style={{ minWidth: 'min(96px, 23cqmin)' }}
          >
            <Button
              type="button"
              onClick={primaryAction.onClick}
              disabled={primaryAction.disabled}
              title={
                primaryAction.disabled
                  ? primaryAction.disabledReason
                  : undefined
              }
              {...(primaryAction.anchor ??
                (tourRowKey
                  ? tourFieldAttr(
                      'library-shell.archive-primary-action',
                      tourWidgetTypeResolved,
                      tourRowKey
                    )
                  : {}))}
              textCase="sentence"
              size="sm"
              fullWidth
              style={{
                gap: 'min(6px, 1.5cqmin)',
                paddingInline: 'min(10px, 2.4cqmin)',
                paddingBlock: 'min(5px, 1.2cqmin)',
                fontSize:
                  'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {PrimaryIcon && (
                <PrimaryIcon
                  className="shrink-0"
                  style={{
                    width: 'min(13px, 3.8cqmin)',
                    height: 'min(13px, 3.8cqmin)',
                  }}
                />
              )}
              <span>{primaryAction.label}</span>
              {/* Screen-reader copy of the badge count — the visible pill is a
                  sibling of the button (so it can render *outside* the button's
                  layout bounds) and therefore isn't part of the button's
                  accessible name. This sr-only node appends the count to the
                  label so a focused screen reader hears "Monitor, 3 students
                  locked" rather than just "Monitor". */}
              {typeof primaryAction.badgeCount === 'number' &&
                primaryAction.badgeCount > 0 && (
                  <span className="sr-only">
                    {', '}
                    {primaryAction.badgeAriaLabel ??
                      `${primaryAction.badgeCount} item${primaryAction.badgeCount === 1 ? '' : 's'} need attention`}
                  </span>
                )}
            </Button>
            {typeof primaryAction.badgeCount === 'number' &&
              primaryAction.badgeCount > 0 && (
                <StatusBadge
                  tone="danger"
                  solid
                  count
                  aria-hidden
                  className="pointer-events-none absolute -right-1.5 -top-1.5 shadow-xs ring-1 ring-white"
                >
                  {primaryAction.badgeCount}
                </StatusBadge>
              )}
          </div>
        )}

        {/* Overflow menu — a same-width spacer is reserved when a row has
            no kebab so the primary-action column stays vertically aligned
            with sibling rows that do. */}
        {secondaryActions && secondaryActions.length > 0 ? (
          <div className="relative z-10 flex shrink-0">
            <OverflowMenu
              items={secondaryActions}
              {...libraryMenuProps({
                rowKey: tourRowKey,
                widgetType: tourWidgetTypeResolved,
                archive: true,
              })}
            />
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="shrink-0"
            style={{ width: 'min(30px, 8cqmin)' }}
          />
        )}
      </div>
    </div>
  );
}
