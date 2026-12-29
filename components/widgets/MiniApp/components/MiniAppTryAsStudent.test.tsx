import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MiniAppTryAsStudent } from './MiniAppTryAsStudent';

describe('MiniAppTryAsStudent layout', () => {
  it('stacks the results panel under the app until the window is wide', () => {
    render(
      <MiniAppTryAsStudent
        title="Fractions"
        html="<p>hi</p>"
        manifest={{ questions: [] }}
        answerKey={{ questions: {} }}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByTitle('Fractions')).toHaveClass('bg-white');
    const body = screen.getByTestId('try-as-student-body');
    expect(body).toHaveClass(
      'flex-col',
      '[@container(min-width:48rem)]:flex-row'
    );
    expect(body.parentElement).toHaveStyle({ containerType: 'inline-size' });
    const panel = screen.getByLabelText('What SpartBoard received');
    expect(panel).toHaveClass(
      'border-t',
      '[@container(min-width:48rem)]:w-[360px]',
      '[@container(min-width:48rem)]:border-l'
    );
    expect(panel).not.toHaveClass('w-[360px]');
  });
});
