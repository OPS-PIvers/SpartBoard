import { describe, expect, it } from 'vitest';
import { normalizeQuizView } from './quizView';

describe('normalizeQuizView', () => {
  it.each(['manager', 'import', 'preview', 'results', 'monitor'] as const)(
    'keeps %s',
    (view) => {
      expect(normalizeQuizView(view)).toBe(view);
    }
  );

  it('opens the manager for a stored editor view, an unknown value or none', () => {
    expect(normalizeQuizView('editor')).toBe('manager');
    expect(normalizeQuizView('bogus')).toBe('manager');
    expect(normalizeQuizView(undefined)).toBe('manager');
  });
});
