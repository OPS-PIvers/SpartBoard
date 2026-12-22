import React from 'react';
import { ListOrdered } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { tourFieldAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import type { QuizStimulus } from '@/types';
import { passageFromText } from '@/utils/quizPassage';
import { passageUpdates } from '@/utils/quizPassage';
import type { SharedEditorTourType } from './stimulusTourType';

export const PassageStructureButton: React.FC<{
  stimulus: QuizStimulus;
  onChange: (updates: Partial<QuizStimulus>) => void;
  tourType?: SharedEditorTourType;
}> = ({ stimulus, onChange, tourType = 'quiz' }) => {
  const { canAccessFeature } = useAuth();
  if (tourType !== 'quiz' || !canAccessFeature('quiz-structured-passages'))
    return null;
  return (
    <Button
      type="button"
      variant="outline"
      textCase="sentence"
      size="sm"
      className="self-start"
      onClick={() =>
        onChange(passageUpdates(passageFromText(stimulus.text ?? '')))
      }
      {...tourFieldAttr(
        'quiz-stimuli.passage-structure',
        tourType,
        stimulus.id
      )}
    >
      <ListOrdered className="h-4 w-4" aria-hidden />
      Make a numbered passage
    </Button>
  );
};
