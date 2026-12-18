import React, { useId, useState } from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { Info, Lock } from 'lucide-react';
import { CollapsibleSection } from './CollapsibleSection';
import { ToggleRow } from '@/components/common/ToggleRow';
import type { BaseSessionOptions } from '@/types';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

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
  tooltip?: string;
  label?: string;
  ariaLabel?: string;
  unlimitedLabel?: string;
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

export const SectionHeader: React.FC<{ label: string }> = ({ label }) => (
  <SectionLabel as="p" tone="brandSoft" space="none" className="pt-1">
    {label}
  </SectionLabel>
);

export type AssignmentSettingsSection =
  'integrity' | 'randomization' | 'feedback';

export interface AssignmentSettingsToggleGroupProps {
  options: BaseSessionOptions;
  onOptionsChange: (next: BaseSessionOptions) => void;
  attemptLimit?: number | null;
  onAttemptLimitChange?: (next: number | null) => void;
  integritySectionLabel?: string;
  modeLocked?: boolean;
  shuffleQuestionsAvailable?: boolean;
  shuffleQuestionsHint?: string;
  hideShuffleQuestions?: boolean;
  excludeSections?: AssignmentSettingsSection[];
  showCopyPasteToggle?: boolean;
  hideCorrectOnBoard?: boolean;
  showLearningTargetsToggle?: boolean;
  feedbackLeadingSlot?: React.ReactNode;
  afterTabWarningsSlot?: React.ReactNode;
  afterAttemptLimitSlot?: React.ReactNode;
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
