import React, { useCallback, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MatchingAnswerEditor } from './MatchingOrderingEditor';

const EMPTY: string[] = [];

const MatchingHarness: React.FC<{ initial: string }> = ({ initial }) => {
  const [correctAnswer, setCorrectAnswer] = useState(initial);
  const [distractors, setDistractors] = useState<string[]>(EMPTY);
  const onChange = useCallback(
    (next: { correctAnswer: string; matchingDistractors: string[] }) => {
      setCorrectAnswer(next.correctAnswer);
      setDistractors(next.matchingDistractors);
    },
    []
  );
  return (
    <MatchingAnswerEditor
      correctAnswer={correctAnswer}
      matchingDistractors={distractors}
      onChange={onChange}
    />
  );
};

describe('MatchingAnswerEditor duplicate-term guard', () => {
  it('does not warn when every term is unique', () => {
    render(<MatchingHarness initial="cat:animal|dog:animal" />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const termInputs = screen.getAllByPlaceholderText('Term');
    termInputs.forEach((input) =>
      expect(input).toHaveAttribute('aria-invalid', 'false')
    );
  });

  it('flags rows with a duplicate term (same wire format teachers can create today)', () => {
    render(<MatchingHarness initial="cat:animal|cat:feline" />);

    expect(screen.getByRole('alert')).toHaveTextContent(/duplicate/i);

    const termInputs = screen.getAllByPlaceholderText('Term');
    expect(termInputs).toHaveLength(2);
    termInputs.forEach((input) =>
      expect(input).toHaveAttribute('aria-invalid', 'true')
    );
  });

  it('is case- and leading-whitespace-insensitive, and clears once the teacher fixes it', () => {
    render(<MatchingHarness initial="Cat:animal| cat:feline" />);
    expect(screen.getByRole('alert')).toBeInTheDocument();

    const termInputs = screen.getAllByPlaceholderText('Term');
    fireEvent.change(termInputs[1], { target: { value: 'dog' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does NOT flag a trailing space on the term (the grader keys them distinctly)', () => {
    render(<MatchingHarness initial="Hello:animal|Hello :feline" />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const termInputs = screen.getAllByPlaceholderText('Term');
    termInputs.forEach((input) =>
      expect(input).toHaveAttribute('aria-invalid', 'false')
    );
  });

  it('collapses internal whitespace the same way the grading engine does', () => {
    render(<MatchingHarness initial="cat  dog:animal|cat dog:mammal" />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    const termInputs = screen.getAllByPlaceholderText('Term');
    termInputs.forEach((input) =>
      expect(input).toHaveAttribute('aria-invalid', 'true')
    );
  });

  it('flags a duplicate introduced by editing an existing unique row to match another', () => {
    render(<MatchingHarness initial="cat:animal|dog:animal" />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    const termInputs = screen.getAllByPlaceholderText('Term');
    fireEvent.change(termInputs[1], { target: { value: 'cat' } });
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('flags blank-term rows that carry definitions (they collide on the grader’s "" key)', () => {
    render(<MatchingHarness initial=":animal|:feline" />);
    expect(screen.getByRole('alert')).toHaveTextContent(/duplicate/i);
    const termInputs = screen.getAllByPlaceholderText('Term');
    termInputs.forEach((input) =>
      expect(input).toHaveAttribute('aria-invalid', 'true')
    );
  });

  it('does not warn on default fully-empty placeholder rows', () => {
    render(<MatchingHarness initial="" />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const termInputs = screen.getAllByPlaceholderText('Term');
    termInputs.forEach((input) =>
      expect(input).toHaveAttribute('aria-invalid', 'false')
    );
  });
});
