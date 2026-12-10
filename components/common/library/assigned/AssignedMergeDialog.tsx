import React from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Modal } from '@/components/common/Modal';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

export interface MergeColumn {
  id: string;
  /** When it was assigned, e.g. "Dec 3, 9:10 AM". */
  label: string;
  /** e.g. "27 students". */
  sub: string;
}

export interface MergeCellView {
  main: string;
  sub: string;
}

export interface MergeRow {
  key: string;
  /** Last, First. */
  name: string;
  cells: Record<string, MergeCellView | null>;
  picked: string;
}

export type AssignedMergeState =
  | { kind: 'loading' }
  | { kind: 'blocked'; message: string }
  | {
      kind: 'ready';
      count: number;
      /** The assignment the results move into, e.g. "Dec 3, 9:10 AM". */
      targetLabel: string;
      columns: MergeColumn[];
      rows: MergeRow[];
      schoology: boolean;
    };

export interface AssignedMergeDialogProps {
  title: string;
  state: AssignedMergeState;
  accent?: string;
  busy: boolean;
  onPick: (rowKey: string, columnId: string) => void;
  onMerge: () => void;
  onClose: () => void;
}

const TEXT = 'text-sm text-slate-700 [overflow-wrap:anywhere]';

/** Merge finished assignments of one item: who moves where, and which result each repeated student keeps. */
export const AssignedMergeDialog: React.FC<AssignedMergeDialogProps> = ({
  title,
  state,
  accent,
  busy,
  onPick,
  onMerge,
  onClose,
}) => {
  const ready = state.kind === 'ready' ? state : null;
  const footer = (
    <div className="flex justify-center gap-2">
      <Button
        type="button"
        onClick={onClose}
        disabled={busy}
        {...tourAttr('assigned-merge.cancel')}
        variant="outline"
        textCase="sentence"
        shape="xl"
      >
        {ready ? 'Cancel' : 'Close'}
      </Button>
      {ready && (
        <Button
          type="button"
          onClick={onMerge}
          disabled={busy}
          {...tourAttr('assigned-merge.confirm')}
          textCase="sentence"
          shape="xl"
        >
          {busy && (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          )}
          Merge
        </Button>
      )}
    </div>
  );

  return (
    <Modal
      isOpen
      onClose={busy ? () => undefined : onClose}
      title={ready ? `Merge ${ready.count} assignments` : 'Merge assignments'}
      accent={accent}
      maxWidth={ready && ready.rows.length > 0 ? 'max-w-2xl' : 'max-w-md'}
      contentClassName="px-5 pt-3 pb-2"
      footerClassName="px-5 pb-5 pt-3"
      captureEscape
      footer={footer}
    >
      <p className="text-sm font-semibold text-slate-800 [overflow-wrap:anywhere]">
        {title}
      </p>
      {state.kind === 'loading' && (
        <p className={`mt-3 flex items-center gap-2 ${TEXT}`} role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Checking the assignments
        </p>
      )}
      {state.kind === 'blocked' && (
        <p className={`mt-3 ${TEXT}`} role="alert">
          {state.message}
        </p>
      )}
      {ready && (
        <>
          <p className={`mt-3 ${TEXT}`}>
            All student results move into the {ready.targetLabel} assignment.
            The other assignments are deleted.
          </p>
          {ready.schoology && (
            <p className={`mt-2 ${TEXT}`}>
              Push the merged assignment to Schoology again to update its
              grades.
            </p>
          )}
          {ready.rows.length > 0 && (
            <MergeTable
              columns={ready.columns}
              rows={ready.rows}
              accent={accent}
              busy={busy}
              onPick={onPick}
            />
          )}
          <p className="mt-3 text-sm font-semibold text-slate-800">
            You cannot undo this.
          </p>
        </>
      )}
    </Modal>
  );
};

const PickButton: React.FC<{
  row: MergeRow;
  column: MergeColumn;
  cell: MergeCellView;
  accent?: string;
  busy: boolean;
  /** Phones show which assignment the result is from inside the button. */
  showColumn?: boolean;
  onPick: (rowKey: string, columnId: string) => void;
}> = ({ row, column, cell, accent, busy, showColumn, onPick }) => {
  const on = row.picked === column.id;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-label={`${row.name}, ${column.label}: ${cell.main}`}
      disabled={busy}
      onClick={() => onPick(row.key, column.id)}
      {...tourFieldAttr('assigned-merge.pick', 'quiz', column.id)}
      className={`w-full min-w-[7.5rem] rounded-lg border px-2 py-1.5 transition-colors [-webkit-tap-highlight-color:transparent] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 ${
        on
          ? 'border-transparent text-white'
          : 'border-slate-200 bg-white text-slate-800 hover:border-slate-400'
      }`}
      style={on ? { backgroundColor: accent ?? '#2d3f89' } : undefined}
    >
      {showColumn && (
        <span
          className={`block text-xs font-semibold ${on ? 'text-white/90' : 'text-slate-600'}`}
        >
          {column.label}
        </span>
      )}
      <span className="block font-bold tabular-nums">{cell.main}</span>
      <span
        className={`block whitespace-nowrap text-xs ${on ? 'text-white/90' : 'text-slate-500'}`}
      >
        {cell.sub}
      </span>
    </button>
  );
};

const MergeTable: React.FC<{
  columns: MergeColumn[];
  rows: MergeRow[];
  accent?: string;
  busy: boolean;
  onPick: (rowKey: string, columnId: string) => void;
}> = ({ columns, rows, accent, busy, onPick }) => (
  <div className="mt-4">
    <p className="text-sm font-semibold text-slate-800">
      These students have results in more than one assignment. Select the result
      to keep.
    </p>
    <ul className="mt-2 space-y-3 sm:hidden">
      {rows.map((r) => (
        <li key={r.key}>
          <p className="text-sm font-semibold text-slate-800 [overflow-wrap:anywhere]">
            {r.name}
          </p>
          <div
            role="radiogroup"
            aria-label={r.name}
            className="mt-1 grid grid-cols-2 gap-1.5"
          >
            {columns.map((c) => {
              const cell = r.cells[c.id];
              return cell ? (
                <PickButton
                  key={c.id}
                  row={r}
                  column={c}
                  cell={cell}
                  accent={accent}
                  busy={busy}
                  showColumn
                  onPick={onPick}
                />
              ) : null;
            })}
          </div>
        </li>
      ))}
    </ul>
    <div className="mt-2 hidden max-h-[45vh] overflow-y-auto rounded-xl border border-slate-200 sm:block">
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-slate-50">
          <tr>
            <th
              scope="col"
              className="border-b border-slate-200 px-3 py-2 text-left font-semibold text-slate-600"
            >
              Student
            </th>
            {columns.map((c) => (
              <th
                key={c.id}
                scope="col"
                className="border-b border-slate-200 px-2 py-2 text-center font-semibold text-slate-700"
              >
                <span className="block whitespace-nowrap">{c.label}</span>
                <span className="block whitespace-nowrap text-xs font-normal text-slate-500">
                  {c.sub}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-slate-100 last:border-0">
              <th
                scope="row"
                className="min-w-[8rem] px-3 py-1.5 text-left font-semibold text-slate-800 break-words"
              >
                {r.name}
              </th>
              {columns.map((c) => {
                const cell = r.cells[c.id];
                if (!cell)
                  return (
                    <td
                      key={c.id}
                      className="px-2 py-1.5 text-center text-slate-400"
                    >
                      <span className="sr-only">No result</span>
                      <span aria-hidden="true">–</span>
                    </td>
                  );
                return (
                  <td key={c.id} className="px-1.5 py-1.5 text-center">
                    <PickButton
                      row={r}
                      column={c}
                      cell={cell}
                      accent={accent}
                      busy={busy}
                      onPick={onPick}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>
);
