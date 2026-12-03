import React from 'react';
import { Pause } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from '../libraryMenuProps';
import type { LibraryMenuAction } from '../types';
import type { AccessBadge } from './assignedWording';

export interface AssignedClassRowProps {
  /** The class in the Quiz view, the assignment in the Class view. */
  title: string;
  badge: AccessBadge;
  detail: string;
  /** The row's one button; tapping the row does the same. */
  main: { label: string; onClick: () => void } | null;
  menuActions: LibraryMenuAction[];
  busy?: boolean;
  /** Extra items after the grey text, such as the scheduled students count. */
  meta?: React.ReactNode;
  tourIndex: number;
  tourWidgetType: string;
}

const WORD: Record<AccessBadge['tone'], string> = {
  success: 'text-emerald-700',
  warn: 'text-amber-700',
  info: 'text-brand-blue-primary',
  scheduled: 'text-slate-600',
  neutral: 'text-slate-500',
};
const TEXT: React.CSSProperties = {
  fontSize: 'calc(min(12.5px, 3.6cqmin) * var(--widget-text-scale, 1))',
};

/** One class of one assignment: status, one main button and a menu for the rest. */
export const AssignedClassRow: React.FC<AssignedClassRowProps> = ({
  title,
  badge,
  detail,
  main,
  menuActions,
  busy = false,
  meta,
  tourIndex,
  tourWidgetType,
}) => {
  const rowKey = `row-${tourIndex + 1}`;
  return (
    <div
      className="group relative flex items-center border-b border-slate-200/60 last:border-b-0"
      style={{
        gap: 'min(10px, 2.2cqmin)',
        padding: 'min(10px, 2.2cqmin) min(4px, 1cqmin)',
      }}
      aria-busy={busy || undefined}
    >
      <span className="min-w-0 flex-1">
        {main ? (
          // no-tour-anchor: the stretched title repeats the main button, which tours point at.
          <button
            type="button"
            onClick={main.onClick}
            disabled={busy}
            tabIndex={-1}
            className="block text-left font-bold text-slate-800 [overflow-wrap:anywhere] after:absolute after:inset-0 after:content-[''] group-hover:text-brand-blue-primary"
            style={{
              fontSize:
                'calc(min(14px, 4.2cqmin) * var(--widget-text-scale, 1))',
              lineHeight: 1.3,
            }}
          >
            {title}
          </button>
        ) : (
          <span
            className="block font-bold text-slate-800 [overflow-wrap:anywhere]"
            style={{
              fontSize:
                'calc(min(14px, 4.2cqmin) * var(--widget-text-scale, 1))',
              lineHeight: 1.3,
            }}
          >
            {title}
          </span>
        )}
        <span
          className="flex min-w-0 flex-wrap items-center text-slate-500 tabular-nums"
          style={{
            ...TEXT,
            columnGap: 'min(6px, 1.4cqmin)',
            rowGap: 'min(2px, 0.5cqmin)',
            marginTop: 'min(2px, 0.5cqmin)',
          }}
        >
          <span
            className={`inline-flex items-center font-semibold ${WORD[badge.tone]}`}
            style={{ gap: 'min(5px, 1.2cqmin)' }}
          >
            {badge.dot && (
              <span
                aria-hidden="true"
                className="shrink-0 rounded-full bg-current"
                style={{
                  width: 'min(7px, 1.8cqmin)',
                  height: 'min(7px, 1.8cqmin)',
                }}
              />
            )}
            {badge.tone === 'warn' && (
              <Pause
                aria-hidden="true"
                strokeWidth={2.5}
                style={{
                  width: 'min(12px, 3.4cqmin)',
                  height: 'min(12px, 3.4cqmin)',
                }}
              />
            )}
            {badge.label}
          </span>
          {detail && <span className="min-w-0">· {detail}</span>}
          {meta && (
            <span
              className="relative z-[1] inline-flex items-center"
              style={{ gap: '0.3em' }}
            >
              <span aria-hidden="true">·</span>
              {meta}
            </span>
          )}
        </span>
      </span>
      {main && (
        <button
          type="button"
          onClick={main.onClick}
          disabled={busy}
          {...tourFieldAttr(
            'library-shell.assigned-class-main',
            tourWidgetType,
            rowKey
          )}
          className="relative z-[1] shrink-0 whitespace-nowrap rounded-lg bg-brand-blue-primary font-bold text-white transition-colors hover:bg-brand-blue-dark active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
          style={{ ...TEXT, padding: 'min(8px, 1.8cqmin) min(14px, 3cqmin)' }}
        >
          {main.label}
        </button>
      )}
      {menuActions.length > 0 ? (
        <span className="relative z-[1] shrink-0">
          <OverflowMenu
            items={menuActions}
            {...libraryMenuProps({
              rowKey,
              widgetType: tourWidgetType,
              archive: true,
            })}
          />
        </span>
      ) : (
        <span
          aria-hidden="true"
          className="shrink-0"
          style={{ width: 'min(30px, 8cqmin)' }}
        />
      )}
    </div>
  );
};
