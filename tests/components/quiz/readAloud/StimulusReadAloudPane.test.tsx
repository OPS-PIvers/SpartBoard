import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QuizStimulus } from '@/types';
import {
  StimulusRenderer,
  type StimulusReadAloud,
} from '@/components/quiz/QuizStimulusView';

const passage: QuizStimulus = {
  id: 's1',
  type: 'text',
  url: '',
  label: '',
  text: 'The creek rose.',
};

const playing: StimulusReadAloud = {
  text: 'The creek rose.',
  status: 'playing',
  highlighted: true,
  chunkIndex: 0,
  onPlay: vi.fn(),
  onStop: vi.fn(),
};

describe('StimulusRenderer read-aloud pane', () => {
  it('follows along with a text passage, as in a quiz', () => {
    render(<StimulusRenderer stimulus={passage} readAloud={playing} light />);
    expect(screen.getByTestId('stimulus-read-aloud-pane')).toHaveTextContent(
      'The creek rose.'
    );
  });

  it('leaves the pane out only when asked', () => {
    render(
      <StimulusRenderer
        stimulus={passage}
        readAloud={{ ...playing, hidePane: true }}
        light
      />
    );
    expect(screen.queryByTestId('stimulus-read-aloud-pane')).toBeNull();
  });
});
