import { Spinner } from '@/components/common/Spinner';
import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Pencil,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { ScorePill } from '@/components/common/sessionViews';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import {
  ResultsDrillRow,
  ResultsSummaryCard,
  ScoreDistributionBars,
} from '@/components/widgets/QuizWidget/components/results/ResultsHome';
import { SegmentedToggle } from '@/components/widgets/QuizWidget/components/results/SegmentedToggle';
import { ResultsSheetButton } from '@/components/widgets/QuizWidget/components/results/ResultsSheetButton';
import type { ResultsSheetExport } from '@/hooks/useResultsSheetExport';
import {
  ResultsOverrideBadge,
  StudentResultsControl,
} from '@/components/widgets/QuizWidget/components/results/StudentResultsControl';
import {
  StudentResultsBulkBar,
  type StudentResultsBulkBarAnchors,
} from '@/components/widgets/QuizWidget/components/results/StudentResultsBulkBar';
import { SelectionSwapRow } from '@/components/widgets/QuizWidget/components/results/SelectionSwapRow';
import type {
  ShowResultsDialogAnchors,
  ShowResultsLevel,
} from '@/components/widgets/QuizWidget/components/results/ShowResultsDialog';
import {
  useStudentResultsSelectionState,
  type StudentResultsActions,
} from '@/components/widgets/QuizWidget/components/results/studentResultsSelection';
import { Checkbox } from '@/components/common/Checkbox';
import {
  OverflowMenu,
  type OverflowMenuItem,
} from '@/components/common/OverflowMenu';
import type { WritingDocExport } from '@/hooks/useWritingDocExport';
import { writingDocStudents } from '@/utils/writingDocExport';
import type { QuizResponse, Toast, WritingGrade } from '@/types';
import { useServerNow } from '@/hooks/useServerNow';
import { logError } from '@/utils/logError';
import { writingEventAllowed } from '@/functions/src/shared/writingResponseState';
import {
  isGradable,
  WRITING_ROW_LABELS,
  writingReleasedGrade,
  type WritingResultRow,
} from '@/utils/writingGrading';
import { NAME_COLLATOR } from '@/utils/collators';
import {
  monitorFooterButtonStyle,
  monitorFooterIcon,
} from '@/components/widgets/QuizWidget/components/monitor/monitorFooterStyles';
import { CONTROL_ICON } from '@/components/widgets/QuizWidget/components/results/resultsStyles';
import type { StudentSort } from '@/components/widgets/QuizWidget/components/results/studentViewPrefs';

const ACCENT = LIBRARY_HEADER_ACCENTS.writing ?? '#854d0e';

export interface WritingResultsViewProps {
  title: string;
  rows: WritingResultRow[];
  maxPoints: number | null;
  loading: boolean;
  error: boolean;
  onBack: () => void;
  onGrade: (studentUid: string) => void;
  sheet?: ResultsSheetExport;
  docs?: WritingDocExport;
  canExport?: boolean;
  classControls?: React.ReactNode;
  resultsActions?: StudentResultsActions;
  onReturn?: (studentUid: string, revise: boolean) => Promise<void>;
  addToast?: (message: string, type?: Toast['type']) => void;
}

const WRITING_RESULTS_LEVELS: ShowResultsLevel[] = [
  { id: 'score-only', title: 'Score only' },
  { id: 'score-and-responses', title: 'Score & Feedback' },
];
const SHORT_LEVELS = { 'score-and-responses': 'feedback' } as const;
const SHOW_DIALOG_ANCHORS: ShowResultsDialogAnchors = {
  level: (level) =>
    tourFieldAttr('writing-results.show-level', 'writing', level),
  expiry: (preset) =>
    tourFieldAttr('writing-results.show-expiry', 'writing', preset),
  cancel: tourTypeAttr('writing-results.show-cancel', 'writing'),
  confirm: tourTypeAttr('writing-results.show-confirm', 'writing'),
};
const BULK_ANCHORS: StudentResultsBulkBarAnchors = {
  show: tourTypeAttr('writing-results.bulk-show', 'writing'),
  hide: tourTypeAttr('writing-results.bulk-hide', 'writing'),
  followClass: tourTypeAttr('writing-results.bulk-follow-class', 'writing'),
  copyNames: tourTypeAttr('writing-results.bulk-copy-names', 'writing'),
  print: tourTypeAttr('writing-results.bulk-print', 'writing'),
  clear: tourTypeAttr('writing-results.bulk-clear', 'writing'),
  dialog: SHOW_DIALOG_ANCHORS,
};
const noToast = (): void => undefined;

const bulkResponse = (r: WritingResultRow): QuizResponse => ({
  studentUid: r.studentUid,
  joinedAt: r.response?.startedAt ?? 0,
  status: isGradable(r) ? 'completed' : 'in-progress',
  answers: [],
  score: null,
  submittedAt: r.response?.turnedInAt ?? null,
});

type Screen = 'home' | 'students';

const headerIcon = { width: 'min(16px, 5cqmin)', height: 'min(16px, 5cqmin)' };
const footerButtonClass =
  'inline-flex items-center whitespace-nowrap rounded-md border border-brand-gray-lighter bg-white font-sans font-semibold text-brand-blue-primary transition-colors hover:border-brand-blue-light disabled:opacity-60';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const gradePercent = (g: WritingGrade | undefined): number | null => {
  if (!g || g.excused || typeof g.pointsAwarded !== 'number') return null;
  const max = g.maxPoints;
  return typeof max === 'number' && max > 0
    ? Math.round((g.pointsAwarded / max) * 100)
    : null;
};

export const WritingResultsView: React.FC<WritingResultsViewProps> = ({
  title,
  rows,
  maxPoints,
  loading,
  error,
  onBack,
  onGrade,
  sheet,
  docs,
  canExport = false,
  classControls,
  resultsActions,
  onReturn,
  addToast = noToast,
}) => {
  const [screen, setScreen] = useState<Screen>('home');
  const selection = useStudentResultsSelectionState();
  const [returning, setReturning] = useState<string | null>(null);
  const [sort, setSort] = useState<StudentSort>('lastName');
  const [hideNames, setHideNames] = useState(false);

  const now = useServerNow(30_000);
  const grades = useMemo(
    () =>
      new Map(
        rows.map((r) => [r.studentUid, writingReleasedGrade(r.response, now)])
      ),
    [rows, now]
  );
  const percentOf = (r: WritingResultRow): number | null =>
    gradePercent(grades.get(r.studentUid));

  const graded = maxPoints !== null;
  const gradable = rows.filter(isGradable);
  const turnedIn = rows.filter(
    (r) => r.state === 'turned-in' || r.state === 'returned'
  ).length;
  const returned = rows.filter((r) => r.state === 'returned').length;
  const scores = rows.flatMap((r) => {
    const p = percentOf(r);
    return p === null ? [] : [p];
  });
  const average =
    scores.length > 0
      ? Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length)
      : null;
  const firstToGrade =
    gradable.find(
      (r) => r.state === 'turned-in' && !grades.get(r.studentUid)
    ) ??
    gradable.find((r) => r.state === 'turned-in') ??
    gradable[0];

  const masked = useMemo(
    () => new Map(rows.map((r, i) => [r.studentUid, `Student ${i + 1}`])),
    [rows]
  );
  const shownName = (r: WritingResultRow): string =>
    hideNames ? (masked.get(r.studentUid) ?? 'Student') : r.name;
  const studentRows = useMemo(() => {
    const key = (r: WritingResultRow): string =>
      hideNames ? (masked.get(r.studentUid) ?? '') : r.sortKey;
    return rows.slice().sort((a, b) => {
      const byName = NAME_COLLATOR.compare(key(a), key(b));
      const scoreOf = (r: WritingResultRow): number =>
        gradePercent(grades.get(r.studentUid)) ?? -1;
      const diff = scoreOf(b) - scoreOf(a);
      return sort === 'score' ? diff || byName : byName;
    });
  }, [grades, hideNames, masked, rows, sort]);

  const goBack = (): void => (screen === 'home' ? onBack() : setScreen('home'));

  const allKeys = rows.map((r) => r.studentUid);
  const allSelected =
    allKeys.length > 0 &&
    allKeys.every((k) => selection.selectedResponseKeys.has(k));
  const anySelected = allKeys.some((k) =>
    selection.selectedResponseKeys.has(k)
  );
  const bulkResponses = useMemo(() => rows.map(bulkResponse), [rows]);
  const selectAllBox = (withLabel: boolean) => (
    <label
      className="flex cursor-pointer items-center font-sans text-brand-gray-primary"
      style={{
        gap: 'min(6px, 1.5cqmin)',
        fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      <Checkbox
        checked={allSelected}
        indeterminate={anySelected && !allSelected}
        ariaLabel={withLabel ? undefined : 'Select all'}
        onChange={() =>
          allSelected
            ? selection.clearSelection()
            : selection.addToSelection(allKeys)
        }
        anchor={
          withLabel && anySelected
            ? undefined
            : tourTypeAttr('writing-results.select-all', 'writing')
        }
        style={CONTROL_ICON}
      />
      {withLabel && 'Select all'}
    </label>
  );

  const doReturn = async (r: WritingResultRow, revise: boolean) => {
    if (!onReturn) return;
    setReturning(r.studentUid);
    try {
      await onReturn(r.studentUid, revise);
      addToast(
        `${revise ? 'Returned for revision' : 'Returned'}: ${shownName(r)}.`,
        'success'
      );
    } catch (err) {
      logError('WritingResultsView.return', err);
      addToast(`Could not return ${shownName(r)}. Try again.`, 'error');
    } finally {
      setReturning(null);
    }
  };
  const exportDocs = docs?.available ? docs : undefined;
  const docStudents = writingDocStudents(rows);
  const docItems = (r: WritingResultRow): OverflowMenuItem[] =>
    exportDocs && isGradable(r)
      ? [
          {
            id: 'export-doc',
            label: 'Export to Docs',
            icon: FileText,
            loading: exportDocs.exporting,
            disabled: exportDocs.locked,
            title: exportDocs.lockedTitle,
            disabledReason: exportDocs.lockedTitle,
            onClick: () => void exportDocs.run(writingDocStudents([r])),
          },
        ]
      : [];
  const failedNames = (exportDocs?.failed ?? []).map((f) => {
    const row = rows.find((r) => r.studentUid === f.studentUid);
    return row ? shownName(row) : hideNames ? 'Student' : f.name;
  });
  const docsBusyOffHome = !!exportDocs?.exporting && screen !== 'home';
  const hasDocProblem = Boolean(exportDocs?.error) || failedNames.length > 0;
  const showDocStatus =
    !!exportDocs &&
    [docsBusyOffHome, exportDocs.link, hasDocProblem].some(Boolean);
  const returnItems = (r: WritingResultRow): OverflowMenuItem[] => {
    const status = r.response?.status;
    if (!onReturn || !status || !isGradable(r)) return [];
    const busy = returning === r.studentUid;
    const items: OverflowMenuItem[] = [];
    if (writingEventAllowed(status, { type: 'return' }))
      items.push({
        id: 'return',
        label: 'Return',
        icon: Undo2,
        loading: busy,
        onClick: () => void doReturn(r, false),
      });
    if (writingEventAllowed(status, { type: 'return-for-revision' }))
      items.push({
        id: 'return-revision',
        label: 'Return for revision',
        icon: RotateCcw,
        loading: busy,
        onClick: () => void doReturn(r, true),
      });
    return items;
  };

  return (
    <div className="relative flex h-full w-full flex-col bg-white font-sans text-brand-gray-dark">
      <div
        className="flex shrink-0 items-center text-white"
        style={{
          backgroundColor: ACCENT,
          gap: 'min(8px, 2cqmin)',
          padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
        }}
      >
        <button
          type="button"
          onClick={goBack}
          aria-label="Back"
          {...tourTypeAttr('writing-results.back', 'writing')}
          className="touch-target-expand relative rounded-md transition-colors hover:bg-white/15"
          style={{ padding: 'min(4px, 1cqmin)' }}
        >
          <ArrowLeft aria-hidden style={headerIcon} />
        </button>
        <p
          className="flex-1 truncate font-sans font-semibold"
          style={{
            fontSize: 'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
          }}
          title={title}
        >
          {screen === 'students' ? 'Students' : title}
        </p>
        <button
          type="button"
          onClick={() => setHideNames((v) => !v)}
          aria-pressed={hideNames}
          aria-label="Hide student names"
          title={hideNames ? 'Show student names' : 'Hide student names'}
          {...tourTypeAttr('writing-results.hide-names', 'writing')}
          className="shrink-0 rounded-md transition-colors hover:bg-white/15"
          style={{ padding: 'min(4px, 1cqmin)' }}
        >
          {hideNames ? (
            <EyeOff aria-hidden style={headerIcon} />
          ) : (
            <Eye aria-hidden style={headerIcon} />
          )}
        </button>
        <span
          className="shrink-0 rounded-full bg-black/25 font-sans font-semibold uppercase tracking-wider text-white"
          style={{
            fontSize: 'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
            padding: 'min(2px, 0.5cqmin) min(8px, 2cqmin)',
          }}
        >
          Results
        </span>
      </div>
      {screen === 'home' && classControls && (
        <div
          className="shrink-0"
          style={{ padding: 'min(12px, 3cqmin) min(12px, 3cqmin) 0' }}
        >
          {classControls}
        </div>
      )}

      {loading ? (
        <div className="flex flex-1 items-center justify-center text-yellow-800">
          <Spinner
            label="Loading"
            style={{ width: 'min(24px, 6cqmin)', height: 'min(24px, 6cqmin)' }}
          />
        </div>
      ) : error ? (
        <ScaledEmptyState
          icon={BarChart3}
          title="Couldn't load results"
          subtitle="Go back and open them again."
        />
      ) : rows.length === 0 ? (
        <ScaledEmptyState
          icon={BarChart3}
          title="No students yet"
          subtitle="Students appear here once they open it."
        />
      ) : (
        <div
          className="flex-1 overflow-y-auto custom-scrollbar"
          style={{ padding: 'min(12px, 3cqmin)' }}
        >
          {screen === 'home' && (
            <div
              className="flex flex-col"
              style={{ gap: 'min(10px, 2.5cqmin)' }}
            >
              {graded ? (
                <>
                  <ResultsSummaryCard
                    label="Class average"
                    value={average !== null ? `${average}%` : 'None yet'}
                    detail={`${turnedIn} of ${rows.length} submitted · ${returned} returned`}
                  />
                  <ScoreDistributionBars scores={scores} />
                </>
              ) : (
                <ResultsSummaryCard
                  label="Submitted"
                  value={`${turnedIn} of ${rows.length}`}
                  detail={`${returned} returned`}
                />
              )}
              <ResultsDrillRow
                label="Students"
                detail={plural(rows.length, 'student')}
                onClick={() => setScreen('students')}
                anchor={tourTypeAttr(
                  'writing-results.drill-students',
                  'writing'
                )}
              />
            </div>
          )}

          {screen === 'students' && (
            <div
              className="flex flex-col"
              style={{ gap: 'min(6px, 1.5cqmin)' }}
            >
              {(graded || resultsActions) && (
                <SelectionSwapRow
                  bar={
                    resultsActions && anySelected ? (
                      <StudentResultsBulkBar
                        responses={bulkResponses}
                        selection={selection}
                        actions={resultsActions}
                        classVisibility="none"
                        resolveName={(resp) => {
                          const row = rows.find(
                            (x) => x.studentUid === resp.studentUid
                          );
                          return row ? shownName(row) : 'Student';
                        }}
                        addToast={addToast}
                        anchors={BULK_ANCHORS}
                        leading={selectAllBox(false)}
                        levels={WRITING_RESULTS_LEVELS}
                        allowProtection={false}
                      />
                    ) : null
                  }
                >
                  <div
                    className="flex flex-wrap items-center"
                    style={{
                      gap: 'min(8px, 2cqmin)',
                      paddingLeft: 'min(10px, 2.5cqmin)',
                    }}
                  >
                    {resultsActions && selectAllBox(true)}
                    {graded && (
                      <div className="ml-auto flex items-center">
                        <SegmentedToggle
                          label="Sort students"
                          value={sort}
                          options={[
                            ['lastName', 'Last name'],
                            ['score', 'Score'],
                          ]}
                          onChange={setSort}
                          anchor={(v) =>
                            tourFieldAttr('writing-results.sort', 'writing', v)
                          }
                        />
                      </div>
                    )}
                  </div>
                </SelectionSwapRow>
              )}
              {studentRows.map((r, i) => {
                const can = isGradable(r);
                const grade = grades.get(r.studentUid);
                const pct = percentOf(r);
                const draftCount = r.response?.draftCount ?? 0;
                const row = `row-${i + 1}`;
                return (
                  <div
                    key={r.studentUid}
                    className="flex items-center rounded-lg border border-brand-gray-lightest bg-white"
                    style={{
                      gap: 'min(8px, 2cqmin)',
                      padding: 'min(7px, 1.8cqmin) min(10px, 2.5cqmin)',
                    }}
                  >
                    {resultsActions && (
                      <Checkbox
                        ariaLabel={`Select ${shownName(r)}`}
                        checked={selection.selectedResponseKeys.has(
                          r.studentUid
                        )}
                        onChange={() => selection.toggle(r.studentUid)}
                        anchor={tourFieldAttr(
                          'writing-results.student-select',
                          'writing',
                          row
                        )}
                        style={CONTROL_ICON}
                      />
                    )}
                    <button
                      type="button"
                      disabled={!can}
                      onClick={() => onGrade(r.studentUid)}
                      {...tourFieldAttr(
                        'writing-results.student-row',
                        'writing',
                        row
                      )}
                      className="flex min-w-0 flex-1 items-center justify-between rounded-sm text-left enabled:hover:text-brand-blue-primary disabled:cursor-default"
                      style={{ gap: 'min(8px, 2cqmin)' }}
                    >
                      <div className="min-w-0">
                        <div
                          className="flex min-w-0 flex-wrap items-center"
                          style={{ gap: 'min(6px, 1.5cqmin)' }}
                        >
                          <p
                            className="truncate font-sans font-medium text-brand-gray-dark"
                            style={{
                              fontSize:
                                'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
                            }}
                            data-pii
                          >
                            {shownName(r)}
                          </p>
                          {resultsActions && (
                            <ResultsOverrideBadge
                              override={r.response?.resultsOverride}
                              shortLevels={SHORT_LEVELS}
                            />
                          )}
                        </div>
                        <p
                          className={`truncate ${r.state === 'turned-in' ? 'font-semibold text-yellow-800' : 'text-brand-gray-primary'}`}
                          style={{
                            fontSize:
                              'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
                          }}
                        >
                          {draftCount > 0
                            ? `${WRITING_ROW_LABELS[r.state]} · Draft ${draftCount}`
                            : WRITING_ROW_LABELS[r.state]}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        {grade?.excused ? (
                          <span
                            className="font-sans font-semibold text-brand-gray-primary"
                            style={{
                              fontSize:
                                'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
                            }}
                          >
                            Excused
                          </span>
                        ) : pct !== null ? (
                          <>
                            <ScorePill score={pct} display="percent" />
                            <p
                              className="text-brand-gray-primary tabular-nums"
                              style={{
                                fontSize:
                                  'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
                              }}
                            >
                              {grade?.pointsAwarded}/{grade?.maxPoints} pts
                            </p>
                          </>
                        ) : null}
                      </div>
                    </button>
                    {resultsActions && r.response && (
                      <StudentResultsControl
                        responseKey={r.studentUid}
                        override={r.response?.resultsOverride}
                        completed={can}
                        displayName={shownName(r)}
                        classVisibility="none"
                        actions={resultsActions}
                        addToast={addToast}
                        triggerAnchor={tourFieldAttr(
                          'writing-results.student-menu',
                          'writing',
                          row
                        )}
                        tourId="writing-results.student-menu-item"
                        tourScope="writing"
                        dialogAnchors={SHOW_DIALOG_ANCHORS}
                        levels={WRITING_RESULTS_LEVELS}
                        allowProtection={false}
                        extraItems={[...returnItems(r), ...docItems(r)]}
                      />
                    )}
                    {!resultsActions && docItems(r).length > 0 && (
                      <OverflowMenu
                        items={docItems(r)}
                        ariaLabel={`Options for ${shownName(r)}`}
                        triggerClassName="rounded-md text-brand-gray-primary hover:bg-brand-gray-lightest hover:text-brand-blue-dark"
                        triggerAnchor={tourFieldAttr(
                          'writing-results.student-menu',
                          'writing',
                          row
                        )}
                        tourId="writing-results.student-menu-item"
                        tourScope="writing"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {showDocStatus && !loading && !error && (
        <div
          className="flex shrink-0 flex-wrap items-center border-t border-brand-gray-lightest font-sans font-semibold"
          style={{
            gap: 'min(8px, 2cqmin)',
            padding: 'min(8px, 2cqmin) min(12px, 3cqmin)',
            fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {docsBusyOffHome && (
            <p
              role="status"
              className="flex items-center text-brand-gray-primary"
              style={{ gap: 'min(6px, 1.5cqmin)' }}
            >
              <Spinner style={monitorFooterIcon} />
              Exporting
            </p>
          )}
          {hasDocProblem && (
            <div
              role="alert"
              className="max-h-24 flex-1 overflow-y-auto text-brand-red-primary custom-scrollbar"
              style={{ minWidth: 'min(200px, 60cqmin)' }}
            >
              {exportDocs.error && <p>{exportDocs.error}</p>}
              {failedNames.length > 0 && (
                <p data-pii>Not exported: {failedNames.join('; ')}</p>
              )}
            </div>
          )}
          {failedNames.length > 0 && (
            <button
              type="button"
              onClick={() => void exportDocs.retry()}
              disabled={exportDocs.exporting || exportDocs.locked}
              title={exportDocs.lockedTitle}
              {...tourTypeAttr('writing-results.retry-docs', 'writing')}
              className={footerButtonClass}
              style={monitorFooterButtonStyle}
            >
              <RotateCcw aria-hidden style={monitorFooterIcon} />
              Try again
            </button>
          )}
          {exportDocs.link && (
            <a
              href={exportDocs.link.url}
              target="_blank"
              rel="noopener noreferrer"
              {...tourTypeAttr('writing-results.open-docs', 'writing')}
              className={`ml-auto ${footerButtonClass}`}
              style={monitorFooterButtonStyle}
            >
              <ExternalLink aria-hidden style={monitorFooterIcon} />
              {exportDocs.link.kind === 'doc' ? 'Open Doc' : 'Open folder'}
            </a>
          )}
        </div>
      )}

      {screen === 'home' && !loading && !error && rows.length > 0 && (
        <div
          className="flex shrink-0 flex-wrap items-center border-t border-brand-gray-lightest"
          style={{
            gap: 'min(8px, 2cqmin)',
            padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
          }}
        >
          <button
            type="button"
            onClick={() => firstToGrade && onGrade(firstToGrade.studentUid)}
            disabled={!firstToGrade}
            {...tourTypeAttr('writing-results.grade', 'writing')}
            className={footerButtonClass}
            style={monitorFooterButtonStyle}
          >
            <Pencil aria-hidden style={monitorFooterIcon} />
            Grade
          </button>
          <div
            className="ml-auto flex min-w-0 flex-wrap items-center justify-end"
            style={{ gap: 'min(8px, 2cqmin)' }}
          >
            {exportDocs && (
              <button
                type="button"
                onClick={() => void exportDocs.run(docStudents)}
                disabled={
                  docStudents.length === 0 ||
                  exportDocs.exporting ||
                  exportDocs.locked
                }
                title={exportDocs.lockedTitle}
                {...tourTypeAttr('writing-results.export-docs', 'writing')}
                className={footerButtonClass}
                style={monitorFooterButtonStyle}
              >
                {exportDocs.exporting ? (
                  <Spinner style={monitorFooterIcon} />
                ) : (
                  <FileText aria-hidden style={monitorFooterIcon} />
                )}
                Export to Docs
              </button>
            )}
            {sheet && (
              <ResultsSheetButton
                sheet={sheet}
                disabled={!canExport}
                exportAnchor={tourTypeAttr('writing-results.export', 'writing')}
                openAnchor={tourTypeAttr(
                  'writing-results.open-sheet',
                  'writing'
                )}
                className={footerButtonClass}
                style={monitorFooterButtonStyle}
                iconStyle={monitorFooterIcon}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
