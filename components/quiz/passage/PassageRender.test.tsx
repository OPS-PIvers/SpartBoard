import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QuizQuestion, QuizStimulus } from '@/types';
import { StimulusRenderer } from '@/components/quiz/QuizStimulusView';
import { PassageRefField } from '@/components/widgets/QuizWidget/components/PassageRefField';
import {
  ANNOTATE_ROOT_ATTR,
  rangeFromOffsets,
  textOffsetIn,
} from '@/utils/stimulusAnnotations';
import { PassageExcerpt } from './PassageExcerpt';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: () => true }),
}));

const stimulus: QuizStimulus = {
  id: 's1',
  type: 'text',
  url: '',
  label: 'Text',
  text: 'Alpha one.\n\nBravo **two**.',
  passage: {
    blocks: [
      { id: 'a', kind: 'paragraph', text: 'Alpha one.' },
      { id: 'b', kind: 'paragraph', text: 'Bravo **two**.' },
    ],
  },
};

const question: QuizQuestion = {
  id: 'q1',
  type: 'MC',
  text: 'Where?',
  correctAnswer: 'a',
  incorrectAnswers: ['b'],
  timeLimit: 0,
};

describe('structured passage rendering', () => {
  it('keeps paragraph numbers out of the text that highlights are counted on', () => {
    const { container } = render(<StimulusRenderer stimulus={stimulus} />);
    const root = container.querySelector<HTMLElement>(
      `[${ANNOTATE_ROOT_ATTR}="text"]`
    ) as HTMLElement;
    expect(root.textContent).toBe('Alpha one.Bravo two.');
    expect(
      [...root.querySelectorAll('[data-paragraph]')].map((p) =>
        p.getAttribute('data-paragraph')
      )
    ).toEqual(['1', '2']);
    const range = rangeFromOffsets(root, 10, 19) as Range;
    expect(range.toString()).toBe('Bravo two');
    expect(textOffsetIn(root, range.startContainer, range.startOffset)).toBe(
      10
    );
  });

  it('quotes paragraphs with their original numbers and no annotation root', () => {
    const { container } = render(
      <PassageExcerpt
        passageRef={{ stimulusId: 's1', from: 2, to: 2 }}
        stimuli={[stimulus]}
      />
    );
    expect(screen.getByText('Paragraph 2')).toBeInTheDocument();
    expect(container.querySelector('p')?.getAttribute('data-paragraph')).toBe(
      '2'
    );
    expect(container.textContent).not.toContain('Alpha');
    expect(container.querySelector(`[${ANNOTATE_ROOT_ATTR}]`)).toBeNull();
  });

  it('attaches the passage when a question quotes it', () => {
    const onChange = vi.fn();
    const onAttach = vi.fn();
    render(
      <PassageRefField
        question={question}
        stimuli={[stimulus]}
        onChange={onChange}
        onAttach={onAttach}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Quote paragraphs' }));
    expect(onChange).toHaveBeenCalledWith({
      stimulusId: 's1',
      from: 1,
      to: 1,
    });
    expect(onAttach).toHaveBeenCalledWith('s1');
  });
});

describe('passage pictures', () => {
  const withImage = (size: { width?: number; height?: number }) => ({
    ...stimulus,
    passage: {
      blocks: [
        {
          id: 'i',
          kind: 'image' as const,
          url: 'https://example.com/a.png',
          alt: 'Chart',
          ...size,
        },
      ],
    },
  });

  it('holds the stored box, and the old placeholder without one', () => {
    const sized = render(
      <StimulusRenderer stimulus={withImage({ width: 800, height: 600 })} />
    );
    const img = screen.getByRole('img', { name: 'Chart' });
    expect(img.getAttribute('width')).toBe('800');
    expect(img.getAttribute('height')).toBe('600');
    expect(img.className).not.toContain('min-h-40');
    fireEvent.load(img);
    expect(img.getAttribute('width')).toBeNull();
    sized.unmount();
    render(<StimulusRenderer stimulus={withImage({})} />);
    const old = screen.getByRole('img', { name: 'Chart' });
    expect(old.getAttribute('width')).toBeNull();
    expect(old.className).toContain('min-h-40');
  });
});
