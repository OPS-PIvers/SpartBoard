import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, FileText, ListPlus, Pencil, Plus } from 'lucide-react';
import { fileAddButtonClass } from '@/components/common/fileAdd/FileAddSources';
import { usePasteFiles } from '@/components/common/fileAdd/usePasteFiles';
import { PICKER_ADD } from './stimulusPickerSelection';
import type {
  QuizStimulus,
  QuizStimulusPaperPlacement,
  QuizStimulusType,
} from '@/types';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { CalculatorKindControl } from './CalculatorKindControl';
import { paperPlacementOf } from '@/utils/paperTestStimuli';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import { AutosaveIndicator } from '@/components/common/EditorModalShell';
import { useEditorAutosave } from '@/components/common/editorAutosaveContext';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { StimulusRenderer } from '@/components/quiz/QuizStimulusView';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import {
  STIMULUS_TYPE_LABELS,
  isDefaultStimulusLabel,
  isEmptyTextStimulus,
  stimulusPickerTitle,
} from '@/utils/quizStimuli';
import { SectionLabel } from '@/components/common/SectionLabel';

const ADD = PICKER_ADD;

const TYPE_TEXT: Record<QuizStimulusType, string> = {
  image: 'text-emerald-700',
  pdf: 'text-red-700',
  audio: 'text-amber-800',
  video: 'text-blue-700',
  youtube: 'text-rose-700',
  'gdoc-embed': 'text-indigo-700',
  text: 'text-slate-600',
  'word-bank': 'text-sky-800',
  calculator: 'text-teal-700',
};

/** Picks the stimuli for one question or bank slot: list on the left, preview on the right. */
export const StimulusPickerModal: React.FC<{
  stimuli: QuizStimulus[];
  attachedIds: string[] | undefined;
  /** "question" or "bank": names what the stimuli attach to. */
  ownerNoun: 'question' | 'bank' | 'modified version';
  /** Short name on the add button, e.g. "Q3". */
  ownerLabel: string;
  /** Where each stimulus is used, e.g. "Q1, Q3". */
  usedOn: (stimulusId: string) => string[];
  onToggle: (stimulusId: string) => void;
  /** A stimulus id, or PICKER_ADD for the add sources. */
  selectedId: string;
  onSelect: (id: string) => void;
  /** Upload, Drive, link and calculator sources, with the picker's own buttons in the row. */
  addArea: (extraSources: React.ReactNode) => React.ReactNode;
  busy: boolean;
  /** Adds files pasted anywhere in the picker, as the Stimuli tab does. */
  onPasteFiles: (files: File[]) => void;
  onAddText: () => void;
  /** Absent when word banks are off. */
  onAddWordBank?: () => void;
  /** Paper tests are on: each stimulus gets an "On paper" switch. */
  onPaperPlacement?: (
    stimulusId: string,
    placement: QuizStimulusPaperPlacement
  ) => void;
  /** Questions a stimulus can print with; a bank draw counts as several. */
  paperUseCount?: (stimulusId: string) => number;
  /** Edits a passage or word bank in place. */
  onUpdateStimulus?: (id: string, updates: Partial<QuizStimulus>) => void;
  onClose: () => void;
}> = ({
  stimuli,
  attachedIds,
  ownerNoun,
  ownerLabel,
  usedOn,
  onToggle,
  selectedId,
  onSelect: setSelectedId,
  addArea,
  busy,
  onPasteFiles,
  onAddText,
  onAddWordBank,
  onPaperPlacement,
  paperUseCount,
  onUpdateStimulus,
  onClose,
}) => {
  const selected = stimuli.find((s) => s.id === selectedId) ?? null;
  const isAttached = (id: string) => attachedIds?.includes(id) ?? false;
  const attachedCount = stimuli.filter((s) => isAttached(s.id)).length;

  const usageText = (id: string) => {
    const on = usedOn(id);
    return on.length > 0 ? `On ${on.join(', ')}` : 'Not used';
  };

  const title = `Stimuli for this ${ownerNoun}`;
  const autosave = useEditorAutosave();
  // Focus stays inside the picker, so a paste lands here even after a click on blank space.
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    bodyRef.current?.focus({ preventScroll: true });
    return () => opener?.focus({ preventScroll: true });
  }, []);
  // Stays on while uploading, so a second paste is dropped instead of reaching the board.
  const onPaste = useCallback(
    (files: File[]) => {
      if (!busy) onPasteFiles(files);
    },
    [busy, onPasteFiles]
  );
  usePasteFiles(onPaste, false, bodyRef);

  return (
    <Modal
      isOpen
      onClose={onClose}
      ariaLabel={title}
      customHeader={
        <ModalHeader
          title={title}
          accent={LIBRARY_HEADER_ACCENTS.quiz}
          actions={
            <>
              {autosave && (
                <span
                  className={
                    autosave.status === 'error'
                      ? 'inline-flex'
                      : 'hidden sm:inline-flex'
                  }
                >
                  <AutosaveIndicator
                    status={autosave.status}
                    onRetry={() => void autosave.flush()}
                    onAccent
                  />
                </span>
              )}
              <button
                type="button"
                onClick={onClose}
                {...tourTypeAttr('quiz-stimuli.picker-close', 'quiz')}
                className="rounded-lg bg-white px-4 py-1.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-white/90"
              >
                Back to quiz
              </button>
            </>
          }
        />
      }
      zIndex="z-modal-deep"
      maxWidth="max-w-5xl"
      contentClassName="p-0 rounded-b-2xl"
    >
      <div
        ref={bodyRef}
        tabIndex={-1}
        data-testid="stimulus-picker-body"
        className="flex h-[min(calc(90vh-4.5rem),680px)] flex-col outline-hidden sm:flex-row"
      >
        <div className="flex max-h-[50%] shrink-0 flex-col border-b border-slate-200 bg-slate-100 sm:max-h-none sm:w-80 sm:border-b-0 sm:border-r">
          <div className="flex items-baseline justify-between gap-2 px-4 pb-2 pt-3">
            <SectionLabel
              as="span"
              size="xs"
              tracking="wider"
              tone="secondary"
              block={false}
            >
              In this quiz
            </SectionLabel>
            <span className="text-xs text-slate-500 tabular-nums">
              {attachedCount} attached
            </span>
          </div>
          <ul className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-slate-200 border-t border-slate-200 pb-2">
            {stimuli.map((s, index) => {
              const attached = isAttached(s.id);
              const active = s.id === selectedId;
              const title = stimulusPickerTitle(s, stimuli);
              const empty = isEmptyTextStimulus(s);
              return (
                <li
                  key={s.id}
                  className={`flex items-stretch ${
                    active
                      ? 'bg-white ring-2 ring-inset ring-brand-blue-primary'
                      : 'hover:bg-slate-200/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onToggle(s.id)}
                    aria-pressed={attached}
                    aria-label={`${attached ? 'Remove' : 'Add'} ${title}`}
                    title={attached ? 'Remove' : `Add to ${ownerLabel}`}
                    {...tourFieldAttr(
                      'quiz-stimuli.attach-stimulus',
                      'quiz',
                      String(index + 1)
                    )}
                    className="flex shrink-0 items-center pl-4 pr-2 [-webkit-tap-highlight-color:transparent]"
                  >
                    <span
                      className={`flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition-colors ${
                        attached
                          ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {attached && (
                        <Check
                          className="h-3 w-3"
                          strokeWidth={3}
                          aria-hidden
                        />
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedId(s.id)}
                    aria-current={active ? 'true' : undefined}
                    {...tourFieldAttr(
                      'quiz-stimuli.attach-preview',
                      'quiz',
                      String(index + 1)
                    )}
                    className="min-w-0 flex-1 py-2.5 pr-4 text-left [-webkit-tap-highlight-color:transparent]"
                  >
                    <span
                      className={`block break-words text-sm leading-snug ${
                        active
                          ? 'font-semibold text-slate-900'
                          : 'text-slate-800'
                      }`}
                    >
                      {title}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs">
                      <span
                        className={`font-bold uppercase tracking-wider text-xxs ${TYPE_TEXT[s.type]}`}
                      >
                        {STIMULUS_TYPE_LABELS[s.type]}
                      </span>
                      <span className="text-slate-500">
                        {empty ? 'Empty' : usageText(s.id)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={() => setSelectedId(ADD)}
            aria-current={selectedId === ADD ? 'true' : undefined}
            {...tourTypeAttr('quiz-stimuli.picker-add', 'quiz')}
            className={`flex w-full shrink-0 items-center gap-2 border-t border-slate-200 px-4 py-3 text-left text-sm font-semibold text-brand-blue-primary [-webkit-tap-highlight-color:transparent] ${
              selectedId === ADD
                ? 'bg-white ring-2 ring-inset ring-brand-blue-primary'
                : 'hover:bg-slate-200/60'
            }`}
          >
            <Plus className="h-4 w-4" aria-hidden />
            Add a stimulus
          </button>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {selected ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 px-5 py-3">
                <div className="min-w-0 flex-1">
                  {onUpdateStimulus ? (
                    <StimulusNameField
                      key={selected.id}
                      stimulus={selected}
                      placeholder={stimulusPickerTitle(selected, stimuli)}
                      onRename={(label) =>
                        onUpdateStimulus(selected.id, { label })
                      }
                    />
                  ) : (
                    <h3 className="break-words text-base font-bold text-slate-800">
                      {stimulusPickerTitle(selected, stimuli)}
                    </h3>
                  )}
                  <p className="text-xs text-slate-500">
                    {STIMULUS_TYPE_LABELS[selected.type]} ·{' '}
                    {usageText(selected.id)}
                  </p>
                </div>
                {onPaperPlacement && selected.type !== 'calculator' && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-600">
                      On paper
                    </span>
                    <SegmentedControl
                      role="radiogroup"
                      ariaLabel="On paper"
                      value={paperPlacementOf(
                        selected,
                        paperUseCount?.(selected.id) ??
                          usedOn(selected.id).length
                      )}
                      onChange={(v) => onPaperPlacement(selected.id, v)}
                      anchor={tourTypeAttr(
                        'quiz-stimuli.paper-placement',
                        'quiz'
                      )}
                      options={[
                        { value: 'question', label: 'With the question' },
                        { value: 'resource', label: 'Resource page' },
                      ]}
                    />
                  </div>
                )}
              </div>
              <div
                data-testid="attach-stimulus-preview"
                className="flex-1 overflow-y-auto custom-scrollbar px-5 pb-6 pt-4"
              >
                {onUpdateStimulus &&
                (selected.type === 'text' || selected.type === 'word-bank') ? (
                  <TextStimulusEditor
                    key={selected.id}
                    stimulus={selected}
                    onChange={(updates) =>
                      onUpdateStimulus(selected.id, updates)
                    }
                  />
                ) : isEmptyTextStimulus(selected) ? (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    <p className="text-sm font-semibold text-slate-700">
                      This {STIMULUS_TYPE_LABELS[selected.type].toLowerCase()}{' '}
                      is empty.
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      Add its text on the Stimuli tab.
                    </p>
                  </div>
                ) : (
                  <div className="flex min-h-full flex-col gap-3">
                    {onUpdateStimulus && selected.type === 'calculator' && (
                      <CalculatorKindControl
                        stimulus={selected}
                        onChange={(updates) =>
                          onUpdateStimulus(selected.id, updates)
                        }
                        anchor={tourTypeAttr(
                          'quiz-stimuli.picker-calculator-kind',
                          'quiz'
                        )}
                        switchAnchor={tourTypeAttr(
                          'quiz-stimuli.picker-calculator-switch',
                          'quiz'
                        )}
                      />
                    )}
                    <StimulusRenderer
                      key={selected.id}
                      stimulus={selected}
                      light
                      enforcePlayLimit={false}
                      calculatorSwitch={false}
                    />
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto custom-scrollbar px-5 pb-6 pt-4">
              <h3 className="mb-3 text-base font-bold text-slate-800">
                Add a stimulus
              </h3>
              <div className="space-y-2">
                {addArea(
                  <>
                    <button
                      type="button"
                      onClick={onAddText}
                      disabled={busy}
                      {...tourTypeAttr('quiz-stimuli.attach-passage', 'quiz')}
                      className={fileAddButtonClass}
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden />
                      Text
                    </button>
                    {onAddWordBank && (
                      <button
                        type="button"
                        onClick={onAddWordBank}
                        disabled={busy}
                        {...tourTypeAttr(
                          'quiz-stimuli.attach-word-bank',
                          'quiz'
                        )}
                        className={fileAddButtonClass}
                      >
                        <ListPlus className="h-3.5 w-3.5" aria-hidden />
                        Word bank
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};

/** Rename box; a default label starts empty so the list's name shows as the placeholder. */
const StimulusNameField: React.FC<{
  stimulus: QuizStimulus;
  placeholder: string;
  onRename: (label: string) => void;
}> = ({ stimulus, placeholder, onRename }) => {
  // Only the label it opened with is hidden, so typing "Text 2" never blanks at "Text".
  const [hideDefault, setHideDefault] = useState(() =>
    isDefaultStimulusLabel(stimulus.type, stimulus.label)
  );
  return (
    <label className="group flex max-w-md items-center gap-1.5 rounded-md border border-transparent px-1.5 -mx-1.5 hover:border-slate-300 focus-within:border-brand-blue-primary">
      <span className="sr-only">Name</span>
      <input
        type="text"
        value={hideDefault ? '' : stimulus.label}
        onChange={(e) => {
          setHideDefault(false);
          onRename(e.target.value);
        }}
        placeholder={placeholder}
        title="Rename"
        {...tourTypeAttr('quiz-stimuli.picker-name', 'quiz')}
        className="min-w-0 flex-1 bg-transparent py-0.5 text-base font-bold text-slate-800 placeholder:text-slate-800 focus:outline-hidden"
      />
      <Pencil
        className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-slate-600"
        aria-hidden
      />
    </label>
  );
};

const COLUMN_VALUES = { '1': 1, '2': 2, '3': 3 } as const;
const COLUMN_KEYS = { 1: '1', 2: '2', 3: '3' } as const;

/** Passage or word bank text, edited right in the picker. */
const TextStimulusEditor: React.FC<{
  stimulus: QuizStimulus;
  onChange: (updates: Partial<QuizStimulus>) => void;
}> = ({ stimulus, onChange }) => {
  const isWordBank = stimulus.type === 'word-bank';
  const fieldId = `picker-text-${stimulus.id}`;
  return (
    <div className="flex h-full min-h-[12rem] flex-col gap-3">
      <label htmlFor={fieldId} className="sr-only">
        {isWordBank ? 'Word bank' : 'Text'}
      </label>
      <textarea
        id={fieldId}
        value={stimulus.text ?? ''}
        onChange={(e) => onChange({ text: e.target.value })}
        placeholder={
          isWordBank
            ? 'Put each word or phrase on its own line.'
            : 'Paste or type the text students will read.'
        }
        {...tourTypeAttr('quiz-stimuli.picker-text', 'quiz')}
        className="min-h-0 w-full flex-1 resize-none rounded-lg border-2 border-slate-200 px-3 py-2.5 text-sm leading-relaxed text-slate-800 focus:border-brand-blue-primary/50 focus:outline-hidden"
      />
      {isWordBank && (
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Columns</span>
          <SegmentedControl
            role="radiogroup"
            ariaLabel="Columns"
            value={COLUMN_KEYS[stimulus.wordBankColumns ?? 1]}
            onChange={(v) => onChange({ wordBankColumns: COLUMN_VALUES[v] })}
            anchor={tourTypeAttr(
              'quiz-stimuli.picker-word-bank-columns',
              'quiz'
            )}
            options={[
              { value: '1', label: '1' },
              { value: '2', label: '2' },
              { value: '3', label: '3' },
            ]}
          />
        </div>
      )}
    </div>
  );
};
