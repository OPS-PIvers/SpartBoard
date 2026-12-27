import React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Checkbox } from '@/components/common/Checkbox';
import { Select } from '@/components/common/Select';
import { tourTypeAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import type { QuizQuestion } from '@/types';
import { canAddPart } from '@/utils/quizPartEditing';
import {
  canGateLaterParts,
  canNeedPartA,
  partGateNote,
  partLetters,
  partMembers,
} from '@/utils/quizPartGroups';

export const QuestionPartHeader: React.FC<{
  question: QuizQuestion;
  questions: QuizQuestion[];
  onChange: (updates: Partial<QuizQuestion>) => void;
  onUnlink: (id: string) => void;
}> = ({ question, questions, onChange, onUnlink }) => {
  const letter = partLetters(questions).get(question.id);
  if (!letter) return null;
  const first = partMembers(questions, question.partGroup)[0];
  const canGate =
    first.id !== question.id &&
    canGateLaterParts(first) &&
    canNeedPartA(question);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h4 className="text-sm font-bold text-slate-800">Part {letter}</h4>
      {canGate && (
        <Checkbox
          checked={question.needsPartA === true}
          onChange={(checked) =>
            onChange({ needsPartA: checked ? true : undefined })
          }
          label={partGateNote(`Part ${letter}`)}
          labelClassName="block text-xs font-bold text-slate-700"
          className="select-none"
          anchor={tourTypeAttr('quiz-editor.part-needs-a', 'quiz')}
        />
      )}
      <Button
        variant="quiet"
        size="xs"
        textCase="sentence"
        onClick={() => onUnlink(question.id)}
        className="ml-auto"
        {...tourTypeAttr('quiz-editor.part-unlink', 'quiz')}
      >
        Unlink
      </Button>
    </div>
  );
};

export const AddPartButton: React.FC<{
  question: QuizQuestion;
  questions: QuizQuestion[];
  onAdd: (id: string) => void;
}> = ({ question, questions, onAdd }) => {
  const { canAccessFeature } = useAuth();
  if (!canAccessFeature('quiz-multi-part-items')) return null;
  if (!canAddPart(questions, question.id)) return null;
  const count = partMembers(questions, question.partGroup).length;
  return (
    <Button
      variant="outline"
      size="sm"
      textCase="sentence"
      icon={<Plus className="w-3.5 h-3.5" aria-hidden />}
      onClick={() => onAdd(question.id)}
      {...tourTypeAttr('quiz-editor.part-add', 'quiz')}
    >
      Add Part {'BCD'[Math.max(count, 1) - 1]}
    </Button>
  );
};

export const OrderingCreditSelect: React.FC<{
  question: QuizQuestion;
  onChange: (updates: Partial<QuizQuestion>) => void;
}> = ({ question, onChange }) => {
  const { canAccessFeature } = useAuth();
  if (question.type !== 'Ordering' || question.allowPartialCredit !== true)
    return null;
  if (!question.orderingCredit && !canAccessFeature('quiz-multi-part-items'))
    return null;
  return (
    <Select<'run' | 'position'>
      aria-label="Partial credit counts"
      value={question.orderingCredit ?? 'run'}
      onChange={(value) =>
        onChange({
          orderingCredit: value === 'position' ? 'position' : undefined,
        })
      }
      options={[
        { value: 'run', label: 'Longest correct run' },
        { value: 'position', label: 'Each correct position' },
      ]}
      className="w-56"
      anchor={tourTypeAttr('quiz-editor.ordering-credit', 'quiz')}
    />
  );
};
