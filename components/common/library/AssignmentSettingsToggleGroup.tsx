/**
 * AssignmentSettingsToggleGroup — shared toggle surface used by every
 * Quiz-style assignment widget.
 *
 * Replaces the previously-duplicated `Quiz Integrity / Question Randomization /
 * Answer Feedback` sections that were copy-pasted between
 * `QuizManager.AssignExtraSlot`, `QuizAssignmentSettingsModal.extraSlot`, and
 * (now) the Video Activity assign modal. Widget-specific blocks (Quiz
 * gamification, VA rewind/penalty/scoreVisibility) plug in via `trailingSlot`.
 *
 * The component renders against the shared `BaseSessionOptions` shape — Quiz
 * and Video Activity options types both extend it. Widget-specific knobs
 * stay on the per-widget extension type and are owned by the parent.
 */

import React, { useId, useState } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { Info, Lock } from 'lucide-react';
import { CollapsibleSection } from './CollapsibleSection';
import { ToggleRow } from '@/components/common/ToggleRow';
import type { BaseSessionOptions } from '@/types';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

/* ─── AttemptLimitRow ─────────────────────────────────────────────────────── */

interface AttemptOption {
  label: string;
  value: number | null;
}

const ATTEMPT_OPTIONS: AttemptOption[] = [
  { label: '1', value: 1 },
  { label: '2', value: 2 },
  { label: '3', value: 3 },
  { label: 'Unlimited', value: null },
];

export interface AttemptLimitRowProps {
  value: number | null;
  onChange: (v: number | null) => void;
  /** Tooltip on the row label. Defaults to the attempt-reset instruction. */
  tooltip?: string;
  /** Visible row label. Defaults to the assignment-settings wording. */
  label?: string;
  /** Accessible name for the button group. Defaults to the visible label. */
  ariaLabel?: string;
  /** Label on the `null` option. Defaults to "Unlimited". */
  unlimitedLabel?: string;
  /** Explanation behind an info button beside the label; tapping it shows the text under the row. */
  info?: string;
  infoAnchor?: TourAnchorAttrs;
}

export const AttemptLimitRow: React.FC<AttemptLimitRowProps> = ({
  value,
  onChange,
  tooltip = 'Remove a student from the live monitor to reset their attempt.',
  label = 'Attempts Allowed',
  ariaLabel,
  unlimitedLabel,
  info,
  infoAnchor,
}) => {
  const [infoOpen, setInfoOpen] = useState(false);
  const infoId = useId();
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="text-sm font-bold text-brand-blue-dark"
            title={info ? undefined : tooltip}
          >
            {label}
          </span>
          {info && (
            <button
              type="button"
              aria-label={info}
              aria-expanded={infoOpen}
              aria-controls={infoId}
              title={info}
              onClick={() => setInfoOpen((open) => !open)}
              className="relative touch-target-expand text-slate-500 hover:text-brand-blue-primary"
              {...infoAnchor}
            >
              <Info className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </span>
        <div
          role="group"
          aria-label={ariaLabel ?? 'Attempts allowed'}
          className="inline-flex rounded-lg border border-slate-200 bg-white overflow-hidden"
        >
          {ATTEMPT_OPTIONS.map((opt) => {
            const optLabel =
              opt.value === null ? (unlimitedLabel ?? opt.label) : opt.label;
            const active = value === opt.value;
            return (
              <button
                key={opt.label}
                type="button"
                aria-pressed={active}
                onClick={() => onChange(opt.value)}
                {...tourFieldAttr(
                  'assign-settings.attempts',
                  'assign',
                  opt.label
                )}
                className={
                  'px-3 py-1.5 text-xs font-bold transition ' +
                  (active
                    ? 'bg-brand-blue-primary text-white'
                    : 'text-slate-600 hover:bg-slate-50')
                }
              >
                {optLabel}
              </button>
            );
          })}
        </div>
      </div>
      {info && infoOpen && (
        <p id={infoId} className="mt-1 text-xs text-slate-600">
          {info}
        </p>
      )}
    </div>
  );
};

/* ─── SectionHeader ───────────────────────────────────────────────────────── */

export const SectionHeader: React.FC<{ label: string }> = ({ label }) => (
  <SectionLabel as="p" tone="brandSoft" space="none" className="pt-1">
    {label}
  </SectionLabel>
);

/* ─── Toggle group ────────────────────────────────────────────────────────── */

export type AssignmentSettingsSection =
  'integrity' | 'randomization' | 'feedback';

export interface AssignmentSettingsToggleGroupProps {
  options: BaseSessionOptions;
  onOptionsChange: (next: BaseSessionOptions) => void;
  /**
   * Optional cap on the number of completed attempts; `null` is unlimited.
   * When `attemptLimit` and `onAttemptLimitChange` are both provided, the
   * Attempts row renders inside the Quiz Integrity section. Omit both to
   * hide it (e.g. widgets that don't track attempt counts yet).
   */
  attemptLimit?: number | null;
  onAttemptLimitChange?: (next: number | null) => void;
  /**
   * Header label for the integrity section. Defaults to "Quiz Integrity"
   * for backwards compat; widgets that aren't Quiz should pass a more
   * appropriate label (e.g. "Activity Integrity" for Video Activity).
   */
  integritySectionLabel?: string;
  /**
   * Quiz-only: when true, renders a "Session mode locked" banner above the
   * toggle group. VA has no session modes today and passes false.
   */
  modeLocked?: boolean;
  /**
   * When false, the "Shuffle Questions" toggle is rendered disabled with a
   * self-paced-only hint. Quiz passes false for teacher/auto modes.
   * Defaults to true.
   */
  shuffleQuestionsAvailable?: boolean;
  /** Hint shown while Shuffle Questions is unavailable. */
  shuffleQuestionsHint?: string;
  /** Hide the "Shuffle Questions" row (Video Activity plays questions in video order). */
  hideShuffleQuestions?: boolean;
  /**
   * Hide entire sections. Currently no widget needs this, but it keeps the
   * door open for widgets that don't expose, e.g., tab-switch detection.
   */
  excludeSections?: AssignmentSettingsSection[];
  /**
   * Show the "Block Copy & Paste" toggle directly under Focus mode
   * in the integrity section. Quiz opts in (it has free-text answer fields a
   * student could paste into); Video Activity has no text inputs and leaves
   * this off. Defaults to false.
   */
  showCopyPasteToggle?: boolean;
  /** Hide "Show correct answer on board" (Quiz after the Review split has no board reveal). */
  hideCorrectOnBoard?: boolean;
  /** Quiz-only: expose the learning-target grouping toggle in Answer Feedback. */
  showLearningTargetsToggle?: boolean;
  /** Rows rendered first inside Answer Feedback (Quiz's "Show score on submit"). */
  feedbackLeadingSlot?: React.ReactNode;
  /**
   * Optional content rendered directly under the Focus mode row
   * (still inside the integrity section). Quiz uses this for the M17 B4
   * during-taking auto-submit threshold control; VA leaves it unset.
   */
  afterTabWarningsSlot?: React.ReactNode;
  /** Rendered right after the attempt limit row (Quiz: overall time limit). */
  afterAttemptLimitSlot?: React.ReactNode;
  /**
   * Optional content rendered after the standard sections. Quiz uses this
   * for the gamification block; VA uses this for rewind/penalty/score
   * visibility. The trailing block can use the exported `SectionHeader`
   * and `ToggleRow` to match the visual style.
   */
  trailingSlot?: React.ReactNode;
  anchors?: {
    focusMode?: TourAnchorAttrs;
    copyPaste?: TourAnchorAttrs;
    shuffleQuestions?: TourAnchorAttrs;
    shuffleAnswerOptions?: TourAnchorAttrs;
  };
}

export const AssignmentSettingsToggleGroup: React.FC<
  AssignmentSettingsToggleGroupProps
> = ({
  options,
  onOptionsChange,
  attemptLimit,
  onAttemptLimitChange,
  modeLocked = false,
  shuffleQuestionsAvailable = true,
  shuffleQuestionsHint = 'Self-paced only.',
  hideShuffleQuestions = false,
  hideCorrectOnBoard = false,
  excludeSections,
  trailingSlot,
  afterAttemptLimitSlot,
  integritySectionLabel,
  showCopyPasteToggle = false,
  showLearningTargetsToggle = false,
  feedbackLeadingSlot,
  afterTabWarningsSlot,
  anchors,
}) => {
  const update = <K extends keyof BaseSessionOptions>(
    key: K,
    value: BaseSessionOptions[K]
  ) => onOptionsChange({ ...options, [key]: value });

  const showSection = (section: AssignmentSettingsSection): boolean =>
    !excludeSections?.includes(section);

  const showAttempts =
    attemptLimit !== undefined && onAttemptLimitChange !== undefined;

  return (
    <>
      {modeLocked && (
        <SectionLabel
          as="div"
          tone="faint"
          block={false}
          className="flex items-center gap-1.5 -mt-2"
        >
          <Lock className="w-3 h-3" />
          Session mode locked
          <span className="font-normal text-slate-400 normal-case tracking-normal">
            — make this assignment inactive to change it.
          </span>
        </SectionLabel>
      )}

      {showSection('integrity') && (
        <>
          <SectionHeader label={integritySectionLabel ?? 'Quiz Integrity'} />
          {showAttempts && (
            <AttemptLimitRow
              value={attemptLimit ?? null}
              onChange={onAttemptLimitChange}
            />
          )}
          {afterAttemptLimitSlot}
          <ToggleRow
            label="Focus mode"
            checked={options.tabWarningsEnabled ?? true}
            onChange={(v) => update('tabWarningsEnabled', v)}
            anchor={
              anchors?.focusMode ??
              tourFieldAttr('assign-settings.toggle', 'assign', 'focus-mode')
            }
          />
          {afterTabWarningsSlot}
          {showCopyPasteToggle && (
            <ToggleRow
              label="Block Copy & Paste"
              checked={options.blockCopyPaste ?? false}
              onChange={(v) => update('blockCopyPaste', v)}
              anchor={
                anchors?.copyPaste ??
                tourFieldAttr(
                  'assign-settings.toggle',
                  'assign',
                  'block-copy-paste'
                )
              }
            />
          )}
        </>
      )}

      {showSection('randomization') && (
        <CollapsibleSection
          label="Question Randomization"
          anchor={tourFieldAttr(
            'assign-settings.section',
            'assign',
            'randomization'
          )}
        >
          {!hideShuffleQuestions && (
            <ToggleRow
              compact
              label="Shuffle Questions"
              checked={options.shuffleQuestions ?? false}
              onChange={(v) => update('shuffleQuestions', v)}
              anchor={
                anchors?.shuffleQuestions ??
                tourFieldAttr(
                  'assign-settings.toggle',
                  'assign',
                  'shuffle-questions'
                )
              }
              disabled={!shuffleQuestionsAvailable}
              hint={
                shuffleQuestionsAvailable ? undefined : shuffleQuestionsHint
              }
            />
          )}
          <ToggleRow
            compact
            label="Shuffle Answer Options"
            checked={options.shuffleAnswerOptions ?? true}
            onChange={(v) => update('shuffleAnswerOptions', v)}
            anchor={
              anchors?.shuffleAnswerOptions ??
              tourFieldAttr(
                'assign-settings.toggle',
                'assign',
                'shuffle-answers'
              )
            }
          />
        </CollapsibleSection>
      )}

      {showSection('feedback') && (
        <CollapsibleSection
          label="Answer Feedback"
          anchor={tourFieldAttr(
            'assign-settings.section',
            'assign',
            'feedback'
          )}
        >
          {feedbackLeadingSlot}
          <ToggleRow
            compact
            label="Show right or wrong after each answer"
            anchor={tourFieldAttr(
              'assign-settings.toggle',
              'assign',
              'show-right-wrong'
            )}
            checked={options.showResultToStudent ?? false}
            onChange={(v) =>
              onOptionsChange(
                v
                  ? { ...options, showResultToStudent: true }
                  : {
                      ...options,
                      showResultToStudent: false,
                      showCorrectAnswerToStudent: false,
                    }
              )
            }
          />
          <ToggleRow
            compact
            label="Show the correct answer when wrong"
            anchor={tourFieldAttr(
              'assign-settings.toggle',
              'assign',
              'reveal-correct'
            )}
            checked={
              (options.showResultToStudent ?? false) &&
              (options.showCorrectAnswerToStudent ?? false)
            }
            onChange={(v) => update('showCorrectAnswerToStudent', v)}
            disabled={!options.showResultToStudent}
          />
          {!hideCorrectOnBoard && (
            <ToggleRow
              compact
              label="Show correct answer on board"
              anchor={tourFieldAttr(
                'assign-settings.toggle',
                'assign',
                'correct-on-board'
              )}
              checked={options.showCorrectOnBoard ?? false}
              onChange={(v) => update('showCorrectOnBoard', v)}
            />
          )}
          {showLearningTargetsToggle && (
            <ToggleRow
              compact
              label="Group results by learning target"
              anchor={tourFieldAttr(
                'assign-settings.toggle',
                'assign',
                'learning-targets'
              )}
              checked={options.showLearningTargets ?? false}
              onChange={(v) => update('showLearningTargets', v)}
            />
          )}
        </CollapsibleSection>
      )}

      {trailingSlot}
    </>
  );
};
