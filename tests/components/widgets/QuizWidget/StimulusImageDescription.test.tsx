import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StimulusTabFields } from '@/components/widgets/QuizWidget/components/StimulusTabFields';
import type { QuizStimulus } from '@/types';

const stimulus = (type: QuizStimulus['type'], alt?: string): QuizStimulus => ({
  id: 's1',
  type,
  url: 'https://example.com/chart.png',
  label: '',
  ...(alt ? { alt } : {}),
});

describe('Image description', () => {
  it('saves what the teacher types and clears the field when emptied', () => {
    const onChange = vi.fn();
    render(
      <StimulusTabFields
        stimulus={stimulus('image', 'Old words')}
        index={0}
        onChange={onChange}
      />
    );
    const box = screen.getByLabelText('Image description');
    expect(box).toHaveValue('Old words');
    fireEvent.change(box, { target: { value: 'Rain by month' } });
    expect(onChange).toHaveBeenLastCalledWith({ alt: 'Rain by month' });
    fireEvent.change(box, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith({ alt: undefined });
  });

  it('is offered for images only', () => {
    render(
      <StimulusTabFields
        stimulus={stimulus('pdf')}
        index={0}
        onChange={vi.fn()}
      />
    );
    expect(screen.queryByLabelText('Image description')).toBeNull();
  });
});
