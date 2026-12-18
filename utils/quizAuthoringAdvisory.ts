import type { QuizQuestion, QuizStimulus } from '@/types';
import { groupIntoStimulusUnits } from '@/utils/quizShuffle';

export type QuizAdvisoryId =
  | 'shuffle-noop'
  /** Text baked into an image is never translated (D10). */
  | 'stimulus-text';

export interface QuizAdvisoryLine {
  id: QuizAdvisoryId;
  text: string;
}

export interface QuizAuthoringAdvisoryInput {
  questions: readonly QuizQuestion[];
  shuffleQuestionsEnabled?: boolean;
  stimuli?: readonly QuizStimulus[];
  translationAvailable?: boolean;
}

type Translate = (key: string, params?: Record<string, unknown>) => string;

export function buildQuizAuthoringAdvisory(
  input: QuizAuthoringAdvisoryInput,
  t: Translate
): QuizAdvisoryLine[] {
  const {
    questions,
    shuffleQuestionsEnabled = false,
    stimuli,
    translationAvailable = false,
  } = input;
  const lines: QuizAdvisoryLine[] = [];

  if (shuffleQuestionsEnabled && questions.length > 1) {
    const units = groupIntoStimulusUnits(questions);
    if (units.length < 2) {
      lines.push({
        id: 'shuffle-noop',
        text: t('quizMediaResponse.authoring.advisory.shuffleNoOp'),
      });
    }
  }

  if (translationAvailable) {
    const referenced = new Set(
      questions.flatMap((q) => [
        ...(q.stimulusIds ?? []),
        ...(q.modifiedStimulusIds ?? []),
        ...(q.modifiedLevel2?.stimulusIds ?? []),
      ])
    );
    const imageCount = (stimuli ?? []).filter(
      (s) => referenced.has(s.id) && (s.type === 'image' || s.type === 'pdf')
    ).length;
    if (imageCount > 0) {
      lines.push({
        id: 'stimulus-text',
        text: t('quizTranslation.authoring.advisory.stimulusText', {
          count: imageCount,
        }),
      });
    }
  }

  return lines;
}
