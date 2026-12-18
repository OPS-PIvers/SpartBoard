import React, { useCallback, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  MatchingAnswerEditor,
  OrderingAnswerEditor,
} from './MatchingOrderingEditor';

const EMPTY: string[] = [];

const MatchingHarness: React.FC = () => {
  const [correctAnswer, setCorrectAnswer] = useState('apple:red|banana:yellow');
  const [distractors, setDistractors] = useState<string[]>(EMPTY);
  const [, setUnrelated] = useState(0);

  const onChange = useCallback(
    (next: { correctAnswer: string; matchingDistractors: string[] }) => {
      setCorrectAnswer(next.correctAnswer);
      setDistractors(next.matchingDistractors);
    },
    []
  );

  return (
    <div>
      <button onClick={() => setUnrelated((n) => n + 1)}>type-prompt</button>
      <button onClick={() => setCorrectAnswer('x:1|y:2')}>
        external-reset
      </button>
      <button onClick={() => setDistractors(['zebra'])}>
        external-distractor
      </button>
      <MatchingAnswerEditor
        correctAnswer={correctAnswer}
        matchingDistractors={distractors}
        onChange={onChange}
      />
    </div>
  );
};

describe('MatchingAnswerEditor under memo', () => {
  it('keeps local row state across unrelated parent renders and edits, and still resets on external answer changes', () => {
    render(<MatchingHarness />);

    const termInputs = screen.getAllByPlaceholderText('Term');
    fireEvent.change(termInputs[0], { target: { value: 'apricot' } });
    expect(screen.getAllByPlaceholderText('Term')[0]).toHaveValue('apricot');

    fireEvent.click(screen.getByText('type-prompt'));
    expect(screen.getAllByPlaceholderText('Term')[0]).toHaveValue('apricot');

    fireEvent.click(screen.getByText('external-reset'));
    expect(screen.getAllByPlaceholderText('Term')[0]).toHaveValue('x');
    expect(screen.getAllByPlaceholderText('Match')[0]).toHaveValue('1');
  });

  it('does not block an external distractor value change', () => {
    render(<MatchingHarness />);
    fireEvent.click(screen.getByText('external-distractor'));
    expect(screen.getByDisplayValue('zebra')).toBeInTheDocument();
  });
});

const OrderingHarness: React.FC = () => {
  const [correctAnswer, setCorrectAnswer] = useState('first|second|third');
  const [, setUnrelated] = useState(0);
  const onChange = useCallback((next: string) => setCorrectAnswer(next), []);
  return (
    <div>
      <button onClick={() => setUnrelated((n) => n + 1)}>type-prompt</button>
      <button onClick={() => setCorrectAnswer('a|b|c')}>external-reset</button>
      <OrderingAnswerEditor correctAnswer={correctAnswer} onChange={onChange} />
    </div>
  );
};

describe('OrderingAnswerEditor under memo', () => {
  it('keeps local row state across unrelated parent renders and still resets on external answer changes', () => {
    render(<OrderingHarness />);

    fireEvent.change(screen.getByPlaceholderText('Item 1'), {
      target: { value: 'first!' },
    });
    fireEvent.click(screen.getByText('type-prompt'));
    expect(screen.getByPlaceholderText('Item 1')).toHaveValue('first!');

    fireEvent.click(screen.getByText('external-reset'));
    expect(screen.getByPlaceholderText('Item 1')).toHaveValue('a');
    expect(screen.getByPlaceholderText('Item 3')).toHaveValue('c');
  });
});
