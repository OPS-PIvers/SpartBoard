import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TourMaterialsSection } from './TourMaterialsSection';

const h = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('@/hooks/useQuiz', () => ({
  useQuiz: () => ({
    quizzes: [{ id: 'q1', title: 'Fractions', driveFileId: 'f1' }],
    loadQuizData: h.load,
  }),
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

describe('TourMaterialsSection', () => {
  it('says so when a sample could not be loaded, and clears it on the next pick', async () => {
    h.load.mockRejectedValueOnce(new Error('gone'));
    h.load.mockResolvedValueOnce({ questions: [] });
    const onChange = vi.fn();
    render(
      <TourMaterialsSection
        materials={[{ id: 'm1', kind: 'quiz', source: 'sample', label: '' }]}
        onChange={onChange}
      />
    );
    const pick = () =>
      fireEvent.change(screen.getByRole('combobox', { name: /Copy from/ }), {
        target: { value: 'q1' },
      });
    pick();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This item couldn’t be loaded. Select it again.'
    );
    expect(onChange).not.toHaveBeenCalled();
    pick();
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
