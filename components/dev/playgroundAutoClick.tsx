import { useEffect, useRef } from 'react';

export interface AutoClickStep {
  selector: string;
  text?: string;
}

const STEP_WAIT_MS = 4000;
const POLL_MS = 100;

const find = (step: AutoClickStep): HTMLElement | null => {
  const all = document.querySelectorAll<HTMLElement>(step.selector);
  for (const el of all) {
    if (!step.text || el.textContent?.includes(step.text)) return el;
  }
  return null;
};

export const AutoClick: React.FC<{ steps: readonly AutoClickStep[] }> = ({
  steps,
}) => {
  const next = useRef(0);
  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    const run = (index: number, started: number) => {
      if (cancelled || index >= steps.length) return;
      const el = find(steps[index]);
      if (el) {
        next.current = index + 1;
        el.click();
        timer = window.setTimeout(() => run(index + 1, performance.now()), 50);
        return;
      }
      if (performance.now() - started > STEP_WAIT_MS) return;
      timer = window.setTimeout(() => run(index, started), POLL_MS);
    };
    run(next.current, performance.now());
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [steps]);
  return null;
};
