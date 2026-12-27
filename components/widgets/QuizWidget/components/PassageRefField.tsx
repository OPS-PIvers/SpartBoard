import React from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { SectionLabel } from '@/components/common/SectionLabel';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { tourAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import type { QuizPassageRef, QuizQuestion, QuizStimulus } from '@/types';
import { stimulusDisplayName } from '@/utils/quizStimuli';
import { clampPassageRef, paragraphCount } from '@/utils/quizPassage';
import { DraftNumberInput } from './DraftNumberInput';

export const PassageRefField: React.FC<{
  question: QuizQuestion;
  stimuli: QuizStimulus[];
  onChange: (passageRef: QuizPassageRef | undefined) => void;
  onAttach: (stimulusId: string) => void;
}> = ({ question, stimuli, onChange, onAttach }) => {
  const { canAccessFeature } = useAuth();
  const passages = stimuli.filter(
    (s) => s.passage && paragraphCount(s.passage) > 0
  );
  const ref = question.passageRef;
  if (!ref && !canAccessFeature('quiz-structured-passages')) return null;
  if (passages.length === 0) return null;

  const current = passages.find((s) => s.id === ref?.stimulusId);
  const set = (stimulus: QuizStimulus, from: number, to: number) => {
    if (!stimulus.passage) return;
    const range = clampPassageRef(stimulus.passage, { from, to });
    if (!range) return;
    onChange({ stimulusId: stimulus.id, ...range });
    if (!question.stimulusIds?.includes(stimulus.id)) onAttach(stimulus.id);
  };
  const range =
    ref && current?.passage ? clampPassageRef(current.passage, ref) : null;
  const count = current?.passage ? paragraphCount(current.passage) : 0;
  const attached = passages.find((s) => question.stimulusIds?.includes(s.id));

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <SectionLabel as="span" size="xs" tracking="wider" space="none">
        Quoted paragraphs
      </SectionLabel>
      {!range || !current ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          textCase="sentence"
          onClick={() => set(attached ?? passages[0], 1, 1)}
          {...tourAttr('quiz-editor.passage-quote-add')}
        >
          Quote paragraphs
        </Button>
      ) : (
        <>
          {passages.length > 1 && (
            <SegmentedControl
              role="radiogroup"
              ariaLabel="Passage"
              value={current.id}
              onChange={(id) => {
                const next = passages.find((s) => s.id === id);
                if (next) set(next, 1, 1);
              }}
              anchor={tourAttr('quiz-editor.passage-quote-passage')}
              options={passages.map((s) => {
                const title = s.passage?.title?.trim();
                return {
                  value: s.id,
                  label: [title, stimulusDisplayName(s)].find(Boolean) ?? '',
                };
              })}
            />
          )}
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            From
            <DraftNumberInput
              aria-label="From paragraph"
              value={range.from}
              min={1}
              max={count}
              integer
              className="w-16!"
              onCommit={(from) => set(current, from, Math.max(from, range.to))}
              anchor={tourAttr('quiz-editor.passage-quote-from')}
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            To
            <DraftNumberInput
              aria-label="To paragraph"
              value={range.to}
              min={1}
              max={count}
              integer
              className="w-16!"
              onCommit={(to) => set(current, Math.min(range.from, to), to)}
              anchor={tourAttr('quiz-editor.passage-quote-to')}
            />
          </label>
          <IconButton
            icon={<X className="h-3.5 w-3.5" />}
            label="Remove quoted paragraphs"
            size="xs"
            onClick={() => onChange(undefined)}
            {...tourAttr('quiz-editor.passage-quote-remove')}
          />
        </>
      )}
    </div>
  );
};
