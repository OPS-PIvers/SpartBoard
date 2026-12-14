import React from 'react';
import { useTranslation } from 'react-i18next';
import type { QuizQuestion } from '@/types';
import { tourTypeAttr } from '@/config/tourAnchors';
import { DOK_LEVELS } from '@/utils/quizDok';
import { labelClass } from './quizEditorFieldStyles';
import { Select } from '@/components/common/Select';

interface BankDokFilterProps {
  questions: readonly Pick<QuizQuestion, 'dok'>[];
  value: number[];
  onChange: (next: number[]) => void;
}

/** Draw only questions at one DOK level; absent unless the bank has levels. */
export const BankDokFilter: React.FC<BankDokFilterProps> = ({
  questions,
  value,
  onChange,
}) => {
  const { t } = useTranslation();
  const hasDok = questions.some((q) => q.dok != null);
  if (!hasDok && value.length === 0) return null;
  return (
    <div>
      <label className={labelClass}>{t('quizDok.level', 'DOK level')}</label>
      <Select
        value={String(value[0] ?? '')}
        aria-label={t('quizDok.level', 'DOK level')}
        onChange={(value) => {
          const level = Number(value);
          onChange(level > 0 ? [level] : []);
        }}
        anchor={tourTypeAttr('quiz-bank-draw.dok', 'quiz')}
      >
        <option value="">{t('quizDok.any', 'Any DOK')}</option>
        {DOK_LEVELS.map((level) => (
          <option key={level} value={level}>
            {t('quizDok.levelOption', {
              level,
              defaultValue: 'DOK {{level}}',
            })}
          </option>
        ))}
      </Select>
    </div>
  );
};
