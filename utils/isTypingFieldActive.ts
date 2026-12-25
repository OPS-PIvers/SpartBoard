export const isTypingFieldActive = (): boolean => {
  const activeEl = document.activeElement as HTMLElement | null;
  return (
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl?.tagName ?? '') ||
    !!activeEl?.isContentEditable
  );
};
