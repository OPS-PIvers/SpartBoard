import '@testing-library/jest-dom';
import React from 'react';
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
        answerKey={{} as never}
        onClose={vi.fn()}
      />
    );
    const body = screen.getByTestId('try-as-student-body');
    expect(body).toHaveClass('flex-col', '@3xl:flex-row');
    expect(body.parentElement).toHaveClass('@container');
    const panel = screen.getByLabelText('What SpartBoard received');
    expect(panel).toHaveClass('border-t', '@3xl:w-[360px]', '@3xl:border-l');
    expect(panel).not.toHaveClass('w-[360px]');
  });
});
