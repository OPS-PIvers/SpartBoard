import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AlertOverlay } from './AlertOverlay';

const button = (name: string) => screen.getByRole('button', { name });

describe('AlertOverlay', () => {
  const Page: React.FC<{ takesFocus?: boolean }> = ({ takesFocus }) => {
    const [shown, setShown] = useState(false);
    return (
      <>
        <textarea aria-label="Answer" onInput={() => setShown(true)} />
        <button type="button">Submit</button>
        {shown && (
          <AlertOverlay
            layer="page"
            className=""
            icon={null}
            title="Stop"
            body={<p>You left.</p>}
            takesFocus={takesFocus}
          >
            <button type="button" onClick={() => setShown(false)}>
              Return
            </button>
          </AlertOverlay>
        )}
      </>
    );
  };

  it('takes focus on itself so typing in flight cannot dismiss it, holds Tab, and returns to the answer', async () => {
    const user = userEvent.setup();
    render(<Page />);
    const answer = screen.getByLabelText('Answer');
    await user.type(answer, 'a');
    const alert = screen.getByRole('alertdialog', { name: 'Stop' });
    expect(alert).toHaveAccessibleDescription('You left.');
    expect(alert).toHaveFocus();
    await user.keyboard(' {Enter}bc');
    expect(screen.getByRole('alertdialog')).toBe(alert);
    expect(answer).toHaveValue('a');
    await user.tab();
    expect(button('Return')).toHaveFocus();
    await user.tab();
    expect(button('Return')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(answer).toHaveFocus();
  });

  it('leaves focus alone in a teacher view of a student screen', async () => {
    const user = userEvent.setup();
    render(<Page takesFocus={false} />);
    await user.type(screen.getByLabelText('Answer'), 'a');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Answer')).toHaveFocus();
  });
});
