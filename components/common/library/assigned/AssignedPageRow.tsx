import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Pause } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import type { AssignedStatus } from '@/utils/assignedStatus';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { libraryMenuProps } from '../libraryMenuProps';
import type { LibraryMenuAction } from '../types';
import { AssignedCheckbox } from './AssignedBulk';
import { useAssignedRowSelect } from './assignedBulkContext';
import {
  assignedDateLabel,
  rowSentence,
  type DueNow,
  type PageStatusWord,
} from './assignedPageWording';

export interface AssignedPageRowProps {
  title: string;
  status: AssignedStatus;
  nowMs: number;
  /** W2: the one button, only when a class needs it now. */
  due: DueNow | null;
  onDue: (due: DueNow) => void;
  /** W1: the whole row opens the assignment page. */
  onOpen: () => void;
  /** Replaces the derived detail, e.g. for paper quizzes. */
  detail?: string[];
  /** Extra items beside the row button (sync pill, skipped marker); kept outside it so their own buttons work. */
  meta?: React.ReactNode;
  /** W3: the same whole-assignment menu as the page header. */
  menuActions: LibraryMenuAction[];
  busy?: boolean;
  tourIndex: number;
  tourWidgetType: string;
  /** Students scheduled for later, shown under the row when the sentence's count is tapped. */
  held?: React.ReactNode;
  heldCount?: number;
}

const WORD_CLASS: Record<PageStatusWord, string> = {
  Open: 'text-emerald-700',
  Paused: 'text-amber-700',
  Closed: 'text-slate-600',
};

const TEXT: React.CSSProperties = {
  fontSize: 'calc(min(12.5px, 3.6cqmin) * var(--widget-text-scale, 1))',
};
const ICON = { width: 'min(16px, 4.5cqmin)', height: 'min(16px, 4.5cqmin)' };

/** One assignment on the dated Assigned list: title, one sentence, and a button only when due (ASSIGNED_LIST_AND_PAGE W1 to W3). */
export const AssignedPageRow: React.FC<AssignedPageRowProps> = ({
  title,
  status,
  nowMs,
  due,
  onDue,
  onOpen,
  detail,
  meta,
  menuActions,
  busy = false,
  tourIndex,
  tourWidgetType,
  held,
  heldCount = 0,
}) => {
  const select = useAssignedRowSelect();
  const [heldOpen, setHeldOpen] = useState(false);
  const showHeld = !!held && heldCount > 0;
  const rowKey = `row-${tourIndex + 1}`;
  const sentence = rowSentence(status, nowMs);
  const parts = detail ?? sentence.detail;
  const word = sentence.word;
  return (
    <div className="border-b border-slate-200/60 last:border-b-0">
      <div
        className={`flex items-center ${select?.selected ? 'bg-brand-blue-lighter/40' : ''}`}
        style={{
          gap: 'min(10px, 2.2cqmin)',
          padding: 'min(10px, 2.2cqmin) min(8px, 1.8cqmin)',
        }}
        aria-busy={busy || undefined}
      >
        {select && (
          <AssignedCheckbox
            state={select.selected ? 'on' : 'off'}
            onToggle={select.toggle}
            label={`Select ${title}`}
            anchor={tourFieldAttr(
              'library-shell.assigned-select-row',
              tourWidgetType,
              rowKey
            )}
          />
        )}
        <div
          className="group relative flex min-w-0 flex-1 items-center rounded-lg text-left"
          style={{ gap: 'min(10px, 2.2cqmin)' }}
        >
          <span className="min-w-0 flex-1">
            {/* The title is the row's button; its ::after stretches over the whole row. */}
            <button
              type="button"
              onClick={select ? select.toggle : onOpen}
              {...tourFieldAttr(
                'library-shell.assigned-open-page',
                tourWidgetType,
                rowKey
              )}
              className="block text-left font-bold text-brand-blue-dark [overflow-wrap:anywhere] after:absolute after:inset-0 after:rounded-lg after:content-[''] group-hover:text-brand-blue-primary focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-brand-blue-primary"
              style={{
                fontSize:
                  'calc(min(14px, 4.2cqmin) * var(--widget-text-scale, 1))',
                lineHeight: 1.3,
              }}
            >
              {title}
            </button>
            <span
              className="flex min-w-0 flex-wrap items-center text-slate-500 tabular-nums"
              style={{
                ...TEXT,
                columnGap: 'min(6px, 1.4cqmin)',
                rowGap: 'min(2px, 0.5cqmin)',
                marginTop: 'min(2px, 0.5cqmin)',
              }}
            >
              {sentence.lead && (
                <span
                  className={`inline-flex items-center font-semibold ${word ? WORD_CLASS[word] : 'text-brand-blue-primary'}`}
                  style={{ gap: 'min(5px, 1.2cqmin)' }}
                >
                  {word === 'Open' && (
                    <span
                      aria-hidden="true"
                      className="shrink-0 rounded-full bg-current"
                      style={{
                        width: 'min(7px, 1.8cqmin)',
                        height: 'min(7px, 1.8cqmin)',
                      }}
                    />
                  )}
                  {word === 'Paused' && (
                    <Pause
                      aria-hidden="true"
                      strokeWidth={2.5}
                      style={{
                        width: 'min(12px, 3.4cqmin)',
                        height: 'min(12px, 3.4cqmin)',
                      }}
                    />
                  )}
                  {sentence.lead}
                </span>
              )}
              {parts.map((p) => (
                <span key={p} className="min-w-0">
                  {sentence.lead || parts[0] !== p ? '· ' : ''}
                  {p}
                </span>
              ))}
              {showHeld && (
                <span
                  className="relative z-[1] inline-flex items-center"
                  style={{ gap: '0.3em' }}
                >
                  {(sentence.lead || parts.length > 0) && (
                    <span aria-hidden="true">·</span>
                  )}
                  <button
                    type="button"
                    aria-expanded={heldOpen}
                    onClick={() => setHeldOpen(!heldOpen)}
                    {...tourFieldAttr(
                      'library-shell.assigned-held-toggle',
                      tourWidgetType,
                      rowKey
                    )}
                    className="relative touch-target-expand inline-flex items-center font-semibold text-brand-blue-primary hover:underline"
                    style={{ gap: 'min(3px, 0.8cqmin)' }}
                  >
                    {heldCount === 1
                      ? '1 student scheduled'
                      : `${heldCount} students scheduled`}
                    <ChevronDown
                      aria-hidden="true"
                      className={`shrink-0 transition-transform ${heldOpen ? 'rotate-180' : ''}`}
                      style={{
                        width: 'min(13px, 3.6cqmin)',
                        height: 'min(13px, 3.6cqmin)',
                      }}
                    />
                  </button>
                </span>
              )}
            </span>
          </span>
        </div>
        {meta && (
          <span
            className="flex shrink-0 items-center text-slate-500"
            style={{ ...TEXT, gap: 'min(6px, 1.4cqmin)' }}
          >
            {meta}
          </span>
        )}
        {due && !select && (
          <button
            type="button"
            onClick={() => onDue(due)}
            disabled={busy}
            {...tourFieldAttr(
              'library-shell.assigned-due-now',
              tourWidgetType,
              rowKey
            )}
            className="shrink-0 whitespace-nowrap rounded-lg bg-brand-blue-lighter font-bold text-brand-blue-primary ring-1 ring-inset ring-brand-blue-light/30 transition-colors hover:bg-brand-blue-lighter/60 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              ...TEXT,
              padding: 'min(8px, 1.8cqmin) min(14px, 3cqmin)',
            }}
          >
            {due.label}
          </button>
        )}
        <span
          className="shrink-0 text-right text-slate-500 tabular-nums [@container(max-width:420px)]:hidden"
          style={{ ...TEXT, minWidth: 'min(72px, 16cqmin)' }}
        >
          {assignedDateLabel(status.createdAt, nowMs)}
        </span>
        {!select && menuActions.length > 0 && (
          <OverflowMenu
            items={menuActions}
            {...libraryMenuProps({
              rowKey,
              widgetType: tourWidgetType,
              archive: true,
            })}
          />
        )}
        {!select && (
          <ChevronRight
            aria-hidden="true"
            className="shrink-0 text-slate-400"
            style={ICON}
          />
        )}
      </div>
      {showHeld && heldOpen && (
        <div
          style={{
            padding: '0 min(8px, 1.8cqmin) min(10px, 2.2cqmin)',
            marginTop: 'calc(-1 * min(6px, 1.4cqmin))',
          }}
        >
          {held}
        </div>
      )}
    </div>
  );
};
