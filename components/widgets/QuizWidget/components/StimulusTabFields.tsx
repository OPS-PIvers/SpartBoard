import { TextAreaField, TextField } from '@/components/common/TextField';
import React, { useContext } from 'react';
import type { QuizStimulus, QuizStimulusPlacement } from '@/types';
import { tourFieldAttr } from '@/config/tourAnchors';
import { hasStimulusTab } from '@/utils/quizStimulusTabs';
import { labelClass } from './quizEditorFieldStyles';
import { StimulusTourTypeContext } from './stimulusTourType';
import { Select } from '@/components/common/Select';

export const StimulusTabFields: React.FC<{
  stimulus: QuizStimulus;
  index: number;
  onChange: (updates: Partial<QuizStimulus>) => void;
}> = ({ stimulus: s, index, onChange }) => {
  const tourType = useContext(StimulusTourTypeContext);
  if (!hasStimulusTab(s.type)) return null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label htmlFor={`tab-label-${s.id}`} className={labelClass}>
          Tab name
        </label>
        <TextField
          id={`tab-label-${s.id}`}
          value={s.tabLabel ?? ''}
          maxLength={40}
          onChange={(v) => onChange({ tabLabel: v ? v : undefined })}
          placeholder="Numbered when empty"
          title={
            tourType === 'quiz'
              ? 'Students see this name on the tab when a question has two or more stimuli.'
              : 'Students see this name on the tab when there are two or more stimuli.'
          }
          anchor={tourFieldAttr(
            'quiz-stimuli.tab-label',
            tourType,
            String(index)
          )}
        />
      </div>
      {s.type === 'image' && (
        <div>
          <label htmlFor={`placement-${s.id}`} className={labelClass}>
            Show
          </label>
          <Select
            id={`placement-${s.id}`}
            value={s.placement === 'inline' ? 'inline' : 'panel'}
            onChange={(value) =>
              onChange({
                placement:
                  value === 'inline'
                    ? ('inline' satisfies QuizStimulusPlacement)
                    : undefined,
              })
            }
            anchor={tourFieldAttr(
              'quiz-stimuli.placement',
              tourType,
              String(index)
            )}
          >
            <option value="panel">Beside the question</option>
            <option value="inline">In the question</option>
          </Select>
        </div>
      )}
      {s.type === 'image' && (
        <div className="sm:col-span-2">
          <label htmlFor={`image-alt-${s.id}`} className={labelClass}>
            Image description
          </label>
          <TextAreaField
            id={`image-alt-${s.id}`}
            value={s.alt ?? ''}
            rows={2}
            maxLength={1000}
            onChange={(v) => onChange({ alt: v ? v : undefined })}
            hint="Screen readers read this to students."
            anchor={tourFieldAttr(
              'quiz-stimuli.image-alt',
              tourType,
              String(index)
            )}
          />
        </div>
      )}
    </div>
  );
};
