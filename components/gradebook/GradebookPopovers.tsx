import React, { Suspense, useContext, useState } from 'react';
import { LazyChunkErrorBoundary } from '@/components/common/LazyChunkErrorBoundary';
import { AuthContext } from '@/context/AuthContextValue';
import {
  hasGradebookResultsView,
  resultsClassFor,
} from '@/utils/gradebook/resultsView';
import { spaNavigate } from '@/utils/plcPath';
import { buildGradebookPath } from '@/utils/gradebookPath';
import { useGradebook, type GradebookColumn } from './GradebookContext';
import { cellAnchorId } from './cellFormat';
import { GradebookCellPopover } from './popovers/GradebookCellPopover';
import { GradebookHeaderPopover } from './popovers/GradebookHeaderPopover';
import { GradebookPushScoresButton } from './popovers/GradebookPushScoresButton';
import type { GradebookCellData, GradebookColumnRef } from './popovers/types';
import { ColumnStandardsSelect } from './targets/ColumnStandardsSelect';
import { lazyNamed } from '@/utils/lazyNamed';

const findAnchor = (attr: string, value: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[${attr}="${CSS.escape(value)}"]`);

const columnRef = (c: GradebookColumn): GradebookColumnRef => ({
  sessionId: c.sessionId,
  kind: c.kind,
  title: c.title,
  dueAt: c.dueAt,
  closeAt: c.closeAt,
  config: c.config,
  completionOnly: c.completionOnly,
});

const GradebookResultsModal = lazyNamed(
  () => import('./GradebookResultsModal'),
  'GradebookResultsModal'
);

interface OpenResults {
  sessionId: string;
  gradeStudentUid?: string;
}

interface GradebookPopoversProps {
  onCellClose: (reason?: 'enter') => void;
}

export const GradebookPopovers: React.FC<GradebookPopoversProps> = ({
  onCellClose,
}) => {
  const { allColumns, roster, students, getCell } = useGradebook();
  const orgId = useContext(AuthContext)?.orgId;
  const [results, setResults] = useState<OpenResults | null>(null);
  const column = allColumns.find((c) => c.sessionId === results?.sessionId);
  return (
    <>
      <OpenPopover onCellClose={onCellClose} onOpenResults={setResults} />
      {results && column && hasGradebookResultsView(column.kind) && (
        <LazyChunkErrorBoundary>
          <Suspense fallback={null}>
            <GradebookResultsModal
              kind={column.kind}
              sessionId={column.sessionId}
              title={column.title}
              gradeStudentUid={results.gradeStudentUid}
              initialClass={resultsClassFor(
                roster,
                students.map((s) => getCell(column.sessionId, s.uid).row),
                results.gradeStudentUid
                  ? getCell(column.sessionId, results.gradeStudentUid).row
                  : null,
                orgId
              )}
              onClose={() => setResults(null)}
            />
          </Suspense>
        </LazyChunkErrorBoundary>
      )}
    </>
  );
};

const OpenPopover: React.FC<
  GradebookPopoversProps & { onOpenResults: (results: OpenResults) => void }
> = ({ onCellClose, onOpenResults }) => {
  const gb = useGradebook();
  const { popover, closePopover, allColumns, students, getCell } = gb;
  if (!popover) return null;
  const column = allColumns.find((c) => c.sessionId === popover.sessionId);
  if (!column) return null;
  const ctx = { rosterId: gb.rosterId, settings: gb.settings, now: gb.now };
  const hasResults = hasGradebookResultsView(column.kind);
  const columnCells: GradebookCellData[] = students.map((s) => {
    const cell = getCell(column.sessionId, s.uid);
    return {
      student: { uid: s.uid, name: s.displayName, firstName: s.firstName },
      row: cell.row,
      mark: cell.mark,
      final: cell.final,
    };
  });

  if (popover.type === 'cell') {
    const anchor = findAnchor(
      'data-gb-cell',
      cellAnchorId(popover.sessionId, popover.studentUid)
    );
    const cell = columnCells.find((c) => c.student.uid === popover.studentUid);
    if (!anchor || !cell) return null;
    return (
      <GradebookCellPopover
        key={cellAnchorId(popover.sessionId, popover.studentUid)}
        anchor={anchor}
        ctx={ctx}
        column={columnRef(column)}
        cell={cell}
        columnCells={columnCells}
        prefill={popover.prefill ?? undefined}
        onClose={onCellClose}
        onNotify={gb.toast}
        onOpenGrader={
          hasResults
            ? (sessionId, gradeStudentUid) =>
                onOpenResults({ sessionId, gradeStudentUid })
            : undefined
        }
      />
    );
  }

  const anchor = findAnchor('data-gb-head', popover.sessionId);
  if (!anchor) return null;
  return (
    <GradebookHeaderPopover
      key={popover.sessionId}
      anchor={anchor}
      ctx={ctx}
      column={columnRef(column)}
      columnCells={columnCells}
      onClose={closePopover}
      onNotify={gb.toast}
      standardsControl={
        <ColumnStandardsSelect
          targets={column.config?.targets ?? []}
          onChange={(targets) =>
            void gb.updateColumn(column.sessionId, { targets })
          }
        />
      }
      pushControl={
        <GradebookPushScoresButton
          column={columnRef(column)}
          columnCells={columnCells}
          onNotify={gb.toast}
        />
      }
      sortedByColumn={
        gb.view.sort.key === 'column' && gb.view.sort.ref === column.sessionId
      }
      onOpenResults={
        hasResults
          ? (c) => {
              closePopover();
              onOpenResults({ sessionId: c.sessionId });
            }
          : undefined
      }
      onAnalyze={(c) =>
        spaNavigate(buildGradebookPath(gb.rosterId, 'assignment', c.sessionId))
      }
      onSortByColumn={(c) => {
        const s = gb.view.sort;
        const same = s.key === 'column' && s.ref === c.sessionId;
        gb.setView({
          sort: {
            key: 'column',
            ref: c.sessionId,
            dir: same && s.dir === 'desc' ? 'asc' : 'desc',
          },
        });
      }}
    />
  );
};
