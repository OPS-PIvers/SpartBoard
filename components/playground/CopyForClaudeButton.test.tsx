import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CopyForClaudeButton } from './CopyForClaudeButton';
import { sketchHandoffLine } from '@/utils/sketchHandoff';

const SKETCH = { id: 'abc-123', title: '  Poll   results ' };

describe('sketchHandoffLine', () => {
  it('names the title, id and site on one line', () => {
    expect(sketchHandoffLine(SKETCH, true)).toBe(
      'Playground sketch "Poll results" (sketch_id abc-123). Read it with get_sketch on the SpartBoard-Dev connector.'
    );
    expect(sketchHandoffLine(SKETCH, false)).toMatch(
      /on the SpartBoard connector\.$/
    );
  });

  it('names an untitled sketch', () => {
    expect(sketchHandoffLine({ id: 'x', title: ' ' }, false)).toContain(
      '"Untitled sketch"'
    );
  });
});

describe('CopyForClaudeButton', () => {
  const writeText = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    writeText.mockReset();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
  });
  afterEach(() => vi.useRealTimers());

  it('copies the line, says Copied, then resets', async () => {
    writeText.mockResolvedValue(undefined);
    const onRow = vi.fn();
    render(
      <div onClick={onRow}>
        <CopyForClaudeButton sketch={SKETCH} />
      </div>
    );
    fireEvent.click(screen.getByRole('button', { name: /Copy for Claude/ }));
    await act(() => Promise.resolve());
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining('(sketch_id abc-123)')
    );
    expect(onRow).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(
      screen.getByRole('button', { name: /Copy for Claude/ })
    ).toBeInTheDocument();
  });

  it('says it could not copy when the clipboard refuses', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    render(<CopyForClaudeButton sketch={SKETCH} compact />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy for Claude' }));
    await act(() => Promise.resolve());
    expect(
      screen.getByRole('button', { name: "Couldn't copy. Try again." })
    ).toBeInTheDocument();
  });
});
