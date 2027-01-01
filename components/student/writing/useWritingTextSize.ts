import { useState, type CSSProperties } from 'react';

export const WRITING_TEXT_SIZE_KEY = 'spart_writing_text_size';

const STEPS = [1, 1.125, 1.25, 1.5];

const savedStep = (): number => {
  try {
    const saved = Number(localStorage.getItem(WRITING_TEXT_SIZE_KEY));
    return Math.max(0, STEPS.indexOf(saved));
  } catch {
    return 0;
  }
};

export interface WritingTextSizeControl {
  canShrink: boolean;
  canGrow: boolean;
  shrink: () => void;
  grow: () => void;
}

export function useWritingTextSize(): {
  style: CSSProperties;
  control: WritingTextSizeControl;
} {
  const [step, setStep] = useState(savedStep);
  const change = (next: number) => {
    setStep(next);
    try {
      localStorage.setItem(WRITING_TEXT_SIZE_KEY, String(STEPS[next]));
    } catch {
      return;
    }
  };
  return {
    style: { '--text-base': `${STEPS[step]}rem` } as CSSProperties,
    control: {
      canShrink: step > 0,
      canGrow: step < STEPS.length - 1,
      shrink: () => change(step - 1),
      grow: () => change(step + 1),
    },
  };
}
