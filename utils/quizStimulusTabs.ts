import type { QuizStimulus, QuizStimulusType } from '@/types';
import { isDocShapedStimulus } from './quizStimuli';

export function hasStimulusTab(type: QuizStimulusType): boolean {
  return type === 'image' || isDocShapedStimulus(type);
}

export function imageInPanel(
  s: Pick<QuizStimulus, 'type' | 'placement'>
): boolean {
  return s.type === 'image' && s.placement !== 'inline';
}

export function splitStimuliForTabs(stimuli: readonly QuizStimulus[]): {
  panel: QuizStimulus[];
  inline: QuizStimulus[];
} {
  const panel: QuizStimulus[] = [];
  const calculators: QuizStimulus[] = [];
  const inline: QuizStimulus[] = [];
  for (const s of stimuli) {
    if (s.type === 'calculator') calculators.push(s);
    else if (isDocShapedStimulus(s.type) || imageInPanel(s)) panel.push(s);
    else inline.push(s);
  }
  return { panel: [...panel, ...calculators], inline };
}

export interface StimulusTabWords {
  calculator: string;
  numbered: (n: number) => string;
}

const ENGLISH_TAB_WORDS: StimulusTabWords = {
  calculator: 'Calculator',
  numbered: (n) => `Tab ${n}`,
};

export function stimulusTabLabels(
  panel: readonly QuizStimulus[],
  words: StimulusTabWords = ENGLISH_TAB_WORDS
): string[] {
  return panel.map((s, i) => {
    if (s.type === 'calculator') return words.calculator;
    const name = s.tabLabel?.trim();
    if (name) return name;
    return words.numbered(i + 1);
  });
}

export function activeStimulusTab(
  panel: readonly QuizStimulus[],
  chosenId: string | null
): string | null {
  if (panel.length === 0) return null;
  return chosenId && panel.some((s) => s.id === chosenId)
    ? chosenId
    : panel[0].id;
}
