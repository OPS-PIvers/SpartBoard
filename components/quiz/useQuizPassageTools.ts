import type { QuizResponse, QuizSession, QuizStimulus } from '@/types';
import { highlightStorageKey } from '@/utils/stimulusAnnotations';
import { STUDENT_VIEW_SESSION_ID } from '@/utils/quizStudentViewSession';
import { useStimulusAnnotations } from './useStimulusAnnotations';
import { useStimulusHighlightPainter } from './useStimulusHighlightPainter';

type PassageSession = Pick<
  QuizSession,
  'id' | 'allowStimulusHighlights' | 'allowLineReader' | 'allowStimulusQuotes'
>;
type PassageResponse = Pick<
  QuizResponse,
  'studentUid' | 'completedAttempts' | 'joinedAt'
>;

/** Stimuli whose text a student can select (Docs and Slides draw as PDFs). */
export const hasSelectableStimulus = (stimuli: readonly QuizStimulus[]) =>
  stimuli.some(
    (s) => s.type === 'text' || s.type === 'pdf' || s.type === 'gdoc-embed'
  );

/** Highlights, notes and guide bar for one attempt, as the session allows. */
export function useQuizPassageTools(
  session: PassageSession,
  response: PassageResponse | null | undefined
) {
  const highlightsOn = session.allowStimulusHighlights === true;
  // Highlights wait for the response doc, so they never land under a placeholder key.
  const uid = highlightsOn ? response?.studentUid : undefined;
  const annotations = useStimulusAnnotations(
    uid && session.id !== STUDENT_VIEW_SESSION_ID
      ? highlightStorageKey(
          session.id,
          uid,
          `${response?.completedAttempts ?? 0}-${response?.joinedAt ?? 0}`
        )
      : null
  );
  useStimulusHighlightPainter(annotations.list, highlightsOn);
  return {
    annotations: highlightsOn ? annotations : undefined,
    stimulusProps: {
      selectableText: session.allowStimulusQuotes === true || highlightsOn,
      docAsPdf: highlightsOn,
      lineReader: session.allowLineReader === true,
    },
  };
}
