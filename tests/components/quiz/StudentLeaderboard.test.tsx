import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@/i18n';
import { StudentLeaderboard } from '@/components/quiz/StudentLeaderboard';
import type { QuizLeaderboardEntry } from '@/types';

const entries = (count: number): QuizLeaderboardEntry[] =>
  Array.from({ length: count }, (_, i) => ({
    pin: String(i + 1),
    name: `Student ${i + 1}`,
    score: 100 - i,
    rank: i + 1,
  }));

const show = (myPin: string) =>
  render(
    <StudentLeaderboard entries={entries(10)} myPin={myPin} scoreSuffix="pts" />
  );

describe('StudentLeaderboard gap', () => {
  it('draws no gap when the student is below the listed ranks', () => {
    show('11');
    expect(screen.queryByText('…')).toBeNull();
    expect(screen.getByText('Student 5')).toBeInTheDocument();
  });

  it('draws the gap above the student\u2019s own row', () => {
    show('8');
    const gap = screen.getByText('…');
    expect(gap.nextElementSibling).toHaveTextContent('Student 8');
    expect(screen.queryByText('Student 5')).toBeNull();
  });
});
