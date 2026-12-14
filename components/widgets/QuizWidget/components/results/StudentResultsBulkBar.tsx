import React, { useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Printer,
  RotateCcw,
  Send,
  Users,
  X,
} from 'lucide-react';
import type {
  QuizResponse,
  QuizScoreVisibility,
  ResultsProtection,
  Toast,
} from '@/types';
import { getResponseDocKey } from '@/hooks/useQuizSession';
import { logError } from '@/utils/logError';
import { canTeacherSubmit } from '@/utils/quizTeacherSubmit';
import {
  ShowResultsDialog,
  type ShowResultsDialogAnchors,
  type ShowResultsLevel,
} from './ShowResultsDialog';
import { tourTypeAttr, type TourAnchorAttrs } from '@/config/tourAnchors';

/** Live-tour anchors for another widget's copy of this bar; Quiz's are the default. */
export interface StudentResultsBulkBarAnchors {
  show: TourAnchorAttrs;
  hide: TourAnchorAttrs;
  followClass: TourAnchorAttrs;
  copyNames: TourAnchorAttrs;
  print: TourAnchorAttrs;
  clear: TourAnchorAttrs;
  dialog: ShowResultsDialogAnchors;
}
import type {
  StudentResultsActions,
  StudentResultsSelection,
} from './studentResultsSelection';
import { copyText } from '@/utils/copyText';

interface StudentResultsBulkBarProps {
  /** Rows on screen; selected keys outside this list are ignored. */
  responses: QuizResponse[];
  selection: StudentResultsSelection;
  actions: StudentResultsActions;
  classVisibility: QuizScoreVisibility;
  resolveName: (response: QuizResponse) => string;
  addToast: (message: string, type?: Toast['type']) => void;
  /** Opens the results print with these students ticked; absent hides the action. */
  onPrint?: (responseKeys: string[]) => void;
  /** Reopens the quiz for these students; resolves true once done. */
  onReopen?: (responseKeys: string[]) => Promise<boolean>;
  /** Why Reopen is unavailable right now, shown on the disabled button. */
  reopenBlockedReason?: string | null;
  /** Turns in these unfinished students' saved answers; resolves true once done. */
  onSubmit?: (responseKeys: string[]) => Promise<boolean>;
  anchors?: StudentResultsBulkBarAnchors;
  /** 'inline' sits flat in a list's header row, with labels only when the widget is wide. */
  variant?: 'banner' | 'inline';
  /** Shown before the count in the inline variant, such as a Select all checkbox. */
  leading?: React.ReactNode;
  /** Another widget's Show results levels, and whether it offers protection. */
  levels?: ShowResultsLevel[];
  allowProtection?: boolean;
}

const plural = (n: number) => `${n} student${n === 1 ? '' : 's'}`;

export const StudentResultsBulkBar: React.FC<StudentResultsBulkBarProps> = ({
  responses,
  selection,
  actions,
  classVisibility,
  resolveName,
  addToast,
  onPrint,
  onReopen,
  reopenBlockedReason = null,
  onSubmit,
  anchors,
  variant = 'banner',
  leading,
  levels,
  allowProtection,
}) => {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [busy, setBusy] = useState<
    'hide' | 'clear' | 'reopen' | 'submit' | null
  >(null);
  const selected = responses.filter((r) =>
    selection.selectedResponseKeys.has(getResponseDocKey(r))
  );
  if (selected.length === 0) return null;

  const keys = selected.map((r) => getResponseDocKey(r) as string);
  const completedKeys = selected
    .filter((r) => r.status === 'completed')
    .map((r) => getResponseDocKey(r) as string);

  const openKeys = selected
    .filter(canTeacherSubmit)
    .map((r) => getResponseDocKey(r) as string);

  const run = async (kind: 'hide' | 'clear') => {
    setBusy(kind);
    try {
      if (kind === 'hide') {
        await actions.hide(keys);
        addToast(`Results hidden from ${plural(keys.length)}.`, 'success');
      } else {
        await actions.clear(keys);
        addToast(
          `${plural(keys.length)} now ${keys.length === 1 ? 'follows' : 'follow'} the class setting.`,
          'success'
        );
      }
      selection.clearSelection();
    } catch (err) {
      logError(`StudentResultsBulkBar.${kind}`, err);
      addToast('Could not update the selected students. Try again.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleShow = async (
    visibility: Exclude<QuizScoreVisibility, 'none'>,
    expiresAt: number | null,
    protection: ResultsProtection | undefined
  ) => {
    try {
      const { responsesUpdated, skipped } = await actions.publish(
        completedKeys,
        visibility,
        expiresAt,
        protection
      );
      const notDone = selected.length - completedKeys.length + skipped;
      addToast(
        notDone > 0
          ? `Results shown to ${plural(responsesUpdated)}. ${plural(notDone)} ${notDone === 1 ? "hasn't" : "haven't"} finished yet.`
          : `Results shown to ${plural(responsesUpdated)}.`,
        'success'
      );
      setDialogOpen(false);
      selection.clearSelection();
    } catch (err) {
      logError('StudentResultsBulkBar.publish', err);
      addToast('Could not show results. Try again.', 'error');
    }
  };

  const reopen = async () => {
    if (!onReopen) return;
    setBusy('reopen');
    try {
      if (await onReopen(completedKeys)) selection.clearSelection();
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    if (!onSubmit) return;
    setBusy('submit');
    try {
      if (await onSubmit(openKeys)) selection.clearSelection();
    } finally {
      setBusy(null);
    }
  };

  const copyNames = async () => {
    const ok = await copyText(selected.map(resolveName).join('\n'), (err) =>
      logError('StudentResultsBulkBar.copyNames', err)
    );
    if (ok) addToast(`Copied ${plural(selected.length)}.`, 'success');
    else addToast('Could not copy names.', 'error');
  };

  const inline = variant === 'inline';
  const buttonCls = inline
    ? 'inline-flex items-center rounded-md font-sans font-semibold text-brand-gray-primary hover:bg-brand-gray-lightest hover:text-brand-gray-darkest disabled:opacity-50 transition-colors'
    : 'inline-flex items-center rounded-md bg-white/15 hover:bg-white/25 font-sans font-semibold text-white disabled:opacity-50 transition-colors';
  const buttonStyle = {
    gap: 'min(4px, 1cqmin)',
    padding: inline
      ? 'min(5px, 1.25cqmin)'
      : 'min(4px, 1cqmin) min(8px, 2cqmin)',
    fontSize: 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))',
  };
  const iconStyle = inline
    ? { width: 'min(14px, 4.5cqmin)', height: 'min(14px, 4.5cqmin)' }
    : { width: 'min(12px, 4cqmin)', height: 'min(12px, 4cqmin)' };
  // Inline buttons drop to icons in a narrow widget, keeping the label as the tooltip.
  const label = (text: string) =>
    inline ? <span className="@max-[560px]:hidden">{text}</span> : text;
  const named = (text: string) =>
    inline ? { 'aria-label': text, title: text } : {};

  return (
    <div
      role="toolbar"
      aria-label="Selected students"
      className={
        inline
          ? 'sticky top-0 z-10 flex items-center bg-white'
          : 'sticky top-0 z-10 flex flex-wrap items-center rounded-lg bg-brand-blue-primary text-white shadow-xs'
      }
      style={
        inline
          ? { gap: 'min(2px, 0.5cqmin)', paddingLeft: 'min(10px, 2.5cqmin)' }
          : {
              gap: 'min(6px, 1.5cqmin)',
              padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
            }
      }
    >
      {inline && leading}
      <span
        className={`font-sans font-bold whitespace-nowrap ${inline ? 'text-brand-gray-darkest' : ''}`}
        style={{
          fontSize: inline
            ? 'calc(min(11px, 3.5cqmin) * var(--widget-text-scale, 1))'
            : 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
          ...(inline ? { marginLeft: 'min(6px, 1.5cqmin)' } : {}),
        }}
      >
        {selected.length} selected
      </span>
      <div className="flex-1" />
      <button
        type="button"
        onClick={() => setDialogOpen(true)}
        {...named('Show results')}
        disabled={busy !== null || completedKeys.length === 0}
        {...(anchors?.show ?? tourTypeAttr('quiz-results.bulk-show', 'quiz'))}
        title={
          completedKeys.length === 0
            ? 'None of the selected students have finished yet'
            : inline
              ? 'Show results'
              : undefined
        }
        className={buttonCls}
        style={buttonStyle}
      >
        <Eye style={iconStyle} />
        {label('Show results')}
      </button>
      <button
        type="button"
        onClick={() => void run('hide')}
        {...named('Hide results')}
        disabled={busy !== null}
        {...(anchors?.hide ?? tourTypeAttr('quiz-results.bulk-hide', 'quiz'))}
        className={buttonCls}
        style={buttonStyle}
      >
        {busy === 'hide' ? (
          <Loader2 className="animate-spin" style={iconStyle} />
        ) : (
          <EyeOff style={iconStyle} />
        )}
        {label('Hide results')}
      </button>
      <button
        type="button"
        onClick={() => void run('clear')}
        {...named('Follow class')}
        disabled={busy !== null}
        title="Remove these students' overrides so they see what the class sees."
        {...(anchors?.followClass ??
          tourTypeAttr('quiz-results.bulk-follow-class', 'quiz'))}
        className={buttonCls}
        style={buttonStyle}
      >
        {busy === 'clear' ? (
          <Loader2 className="animate-spin" style={iconStyle} />
        ) : (
          <Users style={iconStyle} />
        )}
        {label('Follow class')}
      </button>
      <button
        type="button"
        onClick={() => void copyNames()}
        {...named('Copy names')}
        {...(anchors?.copyNames ??
          tourTypeAttr('quiz-results.bulk-copy-names', 'quiz'))}
        className={buttonCls}
        style={buttonStyle}
      >
        <Copy style={iconStyle} />
        {label('Copy names')}
      </button>
      {onPrint && (
        <button
          type="button"
          onClick={() => onPrint(keys)}
          {...named('Print selected')}
          {...(anchors?.print ??
            tourTypeAttr('quiz-results.bulk-print', 'quiz'))}
          className={buttonCls}
          style={buttonStyle}
        >
          <Printer style={iconStyle} />
          {label('Print selected')}
        </button>
      )}
      {onReopen && (
        <button
          type="button"
          onClick={() => void reopen()}
          {...tourTypeAttr('quiz-results.bulk-reopen', 'quiz')}
          disabled={
            busy !== null ||
            reopenBlockedReason !== null ||
            completedKeys.length === 0
          }
          title={
            reopenBlockedReason ??
            (completedKeys.length === 0
              ? 'None of the selected students have submitted'
              : 'Let these students change their answers and submit again')
          }
          className={buttonCls}
          style={buttonStyle}
        >
          {busy === 'reopen' ? (
            <Loader2 className="animate-spin" style={iconStyle} />
          ) : (
            <RotateCcw style={iconStyle} />
          )}
          Reopen
        </button>
      )}
      {onSubmit && (
        <button
          type="button"
          onClick={() => void submit()}
          {...tourTypeAttr('quiz-results.bulk-submit', 'quiz')}
          disabled={busy !== null || openKeys.length === 0}
          title={
            openKeys.length === 0
              ? 'All of the selected students have submitted'
              : 'Submit attempts for selected students?'
          }
          className={buttonCls}
          style={buttonStyle}
        >
          {busy === 'submit' ? (
            <Loader2 className="animate-spin" style={iconStyle} />
          ) : (
            <Send style={iconStyle} />
          )}
          Submit
        </button>
      )}
      <button
        type="button"
        onClick={selection.clearSelection}
        aria-label="Clear selection"
        {...(anchors?.clear ?? tourTypeAttr('quiz-results.bulk-clear', 'quiz'))}
        className="rounded-md hover:bg-white/15 transition-colors"
        style={{ padding: 'min(4px, 1cqmin)' }}
      >
        <X style={iconStyle} />
      </button>
      {dialogOpen && (
        <ShowResultsDialog
          targetLabel={
            completedKeys.length === 1
              ? resolveName(
                  selected.find(
                    (r) => getResponseDocKey(r) === completedKeys[0]
                  ) ?? selected[0]
                )
              : plural(completedKeys.length)
          }
          initialVisibility={classVisibility}
          onClose={() => setDialogOpen(false)}
          onConfirm={handleShow}
          anchors={anchors?.dialog}
          levels={levels}
          allowProtection={allowProtection}
        />
      )}
    </div>
  );
};
