import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SectionRow } from '@/components/widgets/QuizWidget/components/SectionRow';

const shownCount = (chooseCount: number, partCount?: number) => {
  const { unmount } = render(
    <SectionRow
      section={{ id: 's', title: 'Pick', chooseCount }}
      questionCount={3}
      partCount={partCount}
      onUpdate={vi.fn()}
      onRemove={vi.fn()}
      dragHandleAttributes={{}}
      dragHandleListeners={undefined}
    />
  );
  const shown = screen.getByRole('combobox', { name: /students answer/i });
  const text = (shown as HTMLSelectElement).value ?? shown.textContent;
  unmount();
  return text;
};

describe('how many questions students answer in a section', () => {
  it('shows a count saved in parts as whole questions', () => {
    expect(shownCount(4, 6)).toBe('2');
  });

  it('shows a count of whole questions as saved', () => {
    expect(shownCount(1, 6)).toBe('1');
    expect(shownCount(3)).toBe('all');
  });
});
