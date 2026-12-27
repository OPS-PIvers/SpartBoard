import { TextAreaField, TextField } from '@/components/common/TextField';
import React from 'react';
import { GripVertical, Heading, Trash2 } from 'lucide-react';
import { DraftNumberInput } from './DraftNumberInput';
import { MAX_SECTION_AWARD } from '@/utils/quizSectionScoring';
import { countInWholeQuestions } from '@/utils/quizSections';
import type { QuizSection } from '@/types';
import { tourTypeAttr } from '@/config/tourAnchors';
import { Select } from '@/components/common/Select';
import { IconButton } from '@/components/common/IconButton';

interface SectionRowProps {
  section: QuizSection;
  questionCount: number;
  partCount?: number;
  canStop?: boolean;
  scoringOn?: boolean;
  onUpdate: (id: string, patch: Partial<QuizSection>) => void;
  onRemove: (id: string) => void;
  dragHandleAttributes: React.HTMLAttributes<HTMLElement>;
  dragHandleListeners: Record<string, (event: Event) => void> | undefined;
}

export const SectionRow: React.FC<SectionRowProps> = ({
  section,
  questionCount,
  partCount = questionCount,
  canStop = false,
  scoringOn = false,
  onUpdate,
  onRemove,
  dragHandleAttributes,
  dragHandleListeners,
}) => {
  const count = countInWholeQuestions(
    section.chooseCount,
    questionCount,
    partCount
  );
  const notScored = section.notScored === true;
  const choices = Array.from(
    { length: Math.max(0, questionCount - 1) },
    (_, i) => i + 1
  );
  return (
    <div className="group flex items-start gap-2 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2">
      <button
        type="button"
        {...dragHandleAttributes}
        onPointerDown={
          dragHandleListeners?.onPointerDown as
            React.PointerEventHandler<HTMLButtonElement> | undefined
        }
        aria-label="Drag to reorder"
        {...tourTypeAttr('quiz-editor.section-drag', 'quiz')}
        className="mt-1 text-slate-300 hover:text-slate-500 cursor-grab active:cursor-grabbing touch-none p-0.5"
      >
        <GripVertical className="w-4 h-4" />
      </button>
      <Heading
        className="mt-1.5 h-3.5 w-3.5 shrink-0 text-slate-500"
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <TextField
          value={section.title}
          onChange={(v) => onUpdate(section.id, { title: v })}
          aria-label="Section title"
          placeholder="Section title"
          anchor={tourTypeAttr('quiz-editor.section-title', 'quiz')}
          className="font-bold"
        />
        <TextAreaField
          value={section.directions ?? ''}
          onChange={(v) =>
            onUpdate(section.id, {
              directions: v ? v : undefined,
            })
          }
          aria-label="Section directions"
          placeholder="Directions (optional)"
          anchor={tourTypeAttr('quiz-editor.section-directions', 'quiz')}
          rows={2}
          size="sm"
        />
        <label className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
          Students answer
          <Select
            value={count && count < questionCount ? String(count) : 'all'}
            onChange={(value) =>
              onUpdate(section.id, {
                chooseCount: value === 'all' ? undefined : Number(value),
              })
            }
            disabled={questionCount < 2}
            anchor={tourTypeAttr('quiz-editor.section-choose-count', 'quiz')}
            size="xs"
            className="w-auto"
          >
            <option value="all">all</option>
            {choices.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
          {`of these ${questionCount} ${questionCount === 1 ? 'question' : 'questions'}`}
        </label>
        <label className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
          Question order
          <Select
            value={section.keepOrder === true ? 'keep' : 'shuffle'}
            onChange={(value) =>
              onUpdate(section.id, {
                keepOrder: value === 'keep' ? true : undefined,
              })
            }
            title="Shuffle applies when the assignment shuffles questions."
            anchor={tourTypeAttr('quiz-editor.section-order', 'quiz')}
            size="xs"
            className="w-auto"
          >
            <option value="shuffle">Shuffle</option>
            <option value="keep">Keep in order</option>
          </Select>
        </label>
        {(scoringOn || notScored) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
            <label className="flex flex-wrap items-center gap-1.5">
              Scoring
              <Select
                value={notScored ? 'off' : 'on'}
                onChange={(value) =>
                  onUpdate(
                    section.id,
                    value === 'off'
                      ? { notScored: true }
                      : { notScored: undefined, awardPoints: undefined }
                  )
                }
                anchor={tourTypeAttr('quiz-editor.section-scoring', 'quiz')}
                size="xs"
                className="w-auto"
              >
                <option value="on">Scored</option>
                <option value="off">Not scored</option>
              </Select>
            </label>
            {notScored && (
              <label className="flex flex-wrap items-center gap-1.5">
                Points for everyone who submits
                <DraftNumberInput
                  integer
                  min={0}
                  max={MAX_SECTION_AWARD}
                  value={section.awardPoints ?? 0}
                  onCommit={(points) =>
                    onUpdate(section.id, {
                      awardPoints: points > 0 ? points : undefined,
                    })
                  }
                  className="h-7 w-16! px-2! py-0! text-xs"
                  anchor={tourTypeAttr('quiz-editor.section-award', 'quiz')}
                />
              </label>
            )}
          </div>
        )}
        {canStop && (
          <label className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
            After this section
            <Select
              value={section.stopAfter === true ? 'wait' : 'go'}
              onChange={(value) =>
                onUpdate(section.id, {
                  stopAfter: value === 'wait' ? true : undefined,
                })
              }
              anchor={tourTypeAttr('quiz-editor.section-stop', 'quiz')}
              size="xs"
              className="w-auto"
            >
              <option value="go">Go on</option>
              <option value="wait">Wait for teacher</option>
            </Select>
          </label>
        )}
      </div>
      <IconButton
        icon={<Trash2 className="w-3.5 h-3.5" />}
        label="Remove section"
        variant="danger-hover"
        size="xs"
        shape="tight"
        className="opacity-0 group-hover:opacity-100 focus:opacity-100"
        onClick={() => onRemove(section.id)}
        {...tourTypeAttr('quiz-editor.section-remove', 'quiz')}
      />
    </div>
  );
};
