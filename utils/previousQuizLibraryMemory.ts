const KEY = 'spartboard_previous_quiz_library';

export type PreviousQuizLibraryMemory = 'off' | 'on' | 'check';

export const readPreviousQuizLibrary = (): PreviousQuizLibraryMemory => {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'on' || saved === 'check' ? saved : 'off';
  } catch {
    return 'off';
  }
};

export const rememberPreviousQuizLibrary = (
  next: PreviousQuizLibraryMemory
): void => {
  try {
    if (next === 'off') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    return;
  }
};
