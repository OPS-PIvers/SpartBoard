import { flushSync } from 'react-dom';

export function withViewTransition(update: () => void): void {
  if (typeof document === 'undefined' || !document.startViewTransition) {
    update();
    return;
  }
  document.startViewTransition(() => {
    flushSync(update);
  });
}

export function chipViewTransitionName(studentName: string): string {
  const safe = studentName.replace(/[^A-Za-z0-9_-]/g, '-');
  return `chip-${safe}`;
}
