import type { QuizStimulus } from '@/types';

export const PICKER_ADD = '__add__';

export const initialPickerSelection = (
  stimuli: QuizStimulus[],
  attachedIds: string[] | undefined
): string =>
  attachedIds?.find((id) => stimuli.some((s) => s.id === id)) ??
  stimuli[0]?.id ??
  PICKER_ADD;
