import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LimitsAndEditing } from './LimitsAndEditing';

const Host = ({ start }: { start: number }) => {
  const [limit, setLimit] = useState(start);
  return (
    <>
      <LimitsAndEditing
        widgetId="w1"
        widgetType="activity-wall"
        maxPostsPerStudent={limit}
        allowStudentEdit={false}
        allowStudentDelete={false}
        onChange={(patch) =>
          patch.maxPostsPerStudent !== undefined &&
          setLimit(patch.maxPostsPerStudent)
        }
      />
      <output>{limit}</output>
    </>
  );
};

const box = () => screen.getByLabelText<HTMLInputElement>('Custom limit');

describe('LimitsAndEditing custom limit', () => {
  it('keeps the box open while a new number is typed over the old one', () => {
    render(<Host start={10} />);
    fireEvent.change(box(), { target: { value: '1' } });
    expect(box().value).toBe('1');
    fireEvent.change(box(), { target: { value: '12' } });
    expect(screen.getByRole('status').textContent).toBe('12');
  });

  it('lets the box be emptied and keeps the last limit until a number is typed', () => {
    render(<Host start={10} />);
    fireEvent.change(box(), { target: { value: '' } });
    expect(box().value).toBe('');
    expect(screen.getByRole('status').textContent).toBe('10');
    fireEvent.blur(box());
    expect(box().value).toBe('10');
  });

  it('closes the box when a preset is selected', () => {
    render(<Host start={10} />);
    fireEvent.change(box(), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: '3' }));
    expect(screen.queryByLabelText('Custom limit')).toBeNull();
  });
});
