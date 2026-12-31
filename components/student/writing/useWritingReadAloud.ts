import { useCallback, useMemo, useRef } from 'react';
import type {
  QuizPublicQuestion,
  QuizReadAloudPart,
  QuizStimulus,
  WritingAssignmentSession,
} from '@/types';
import type { StimulusReadAloud } from '@/components/quiz/QuizStimulusView';
import { sameReadAloudPart } from '@/components/quiz/readAloud/readAloudHighlight';
import { useQuizReadAloud } from '@/components/quiz/readAloud/useQuizReadAloud';
import {
  chunkReadAloudText,
  readAloudPartKey,
  synthesizeQuizAudio,
  type SynthesizeQuizAudioResult,
} from '@/utils/quizReadAloudApi';
import { stimulusSpokenText } from '@/utils/quizStimuli';
import type { WritingShellReadAloud } from './WritingStudentShell';

const PROMPT_ID = 'prompt';

export function useWritingReadAloud({
  session,
  enabled,
}: {
  session: Pick<WritingAssignmentSession, 'id' | 'prompt' | 'stimuli'>;
  enabled: boolean;
}): WritingShellReadAloud | undefined {
  const { id: sessionId, prompt, stimuli } = session;
  const questions = useMemo<QuizPublicQuestion[]>(
    () => [
      {
        id: PROMPT_ID,
        type: 'free-response',
        text: prompt,
        timeLimit: 0,
        stimulusIds: (stimuli ?? []).map((s) => s.id),
      },
    ],
    [prompt, stimuli]
  );
  const textById = useMemo(
    () =>
      Object.fromEntries(
        (stimuli ?? []).map((s) => [s.id, stimulusSpokenText(s)])
      ),
    [stimuli]
  );
  const heard = useRef(new Map<string, SynthesizeQuizAudioResult>());
  const synthesize = useCallback(
    async (part: QuizReadAloudPart) => {
      const key = readAloudPartKey(PROMPT_ID, part);
      const hit = heard.current.get(key);
      if (hit) return hit;
      const result = await synthesizeQuizAudio({
        mode: 'writing',
        sessionId,
        part,
      });
      heard.current.set(key, result);
      return result;
    },
    [sessionId]
  );
  const controller = useQuizReadAloud({
    enabled,
    sessionId,
    manifest: undefined,
    canonicalQuestions: questions,
    question: questions[0],
    nextQuestion: undefined,
    stimulusTextById: textById,
    synthesize,
    autoReadOffered: false,
  });
  if (!controller.enabled) return undefined;
  const forStimulus = (s: QuizStimulus): StimulusReadAloud | undefined => {
    const text = controller.stimulusText(s.id);
    if (!text) return undefined;
    const part = { kind: 'stimulus', stimulusId: s.id } as const;
    return {
      text,
      status: controller.statusOf(part),
      highlighted: sameReadAloudPart(part, controller.highlightedPart),
      chunkIndex: controller.chunkIndex,
      hidePane: s.type === 'text' && chunkReadAloudText(text).length === 1,
      onPlay: () => controller.play(part),
      onStop: controller.stop,
    };
  };
  return { controller, forStimulus };
}
