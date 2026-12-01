import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import ClassesWidget from './ClassesWidget';

describe('ClassesWidget (retired)', () => {
  const mockWidget = {
    id: '1',
    type: 'classes' as const,
    x: 0,
    y: 0,
    w: 6,
    h: 4,
    z: 1,
    flipped: false,
    config: {},
  };

  it('says the classes moved to the sidebar', () => {
    render(<ClassesWidget widget={mockWidget} />);
    expect(
      screen.getByText('Classes moved to the sidebar')
    ).toBeInTheDocument();
  });

  it("opens the sidebar's Classes section", async () => {
    const user = userEvent.setup();
    const dispatchSpy = vi.spyOn(window, 'dispatchEvent');

    render(<ClassesWidget widget={mockWidget} />);
    await user.click(screen.getByRole('button', { name: 'Open sidebar' }));

    const event = dispatchSpy.mock.calls
      .map(([e]) => e)
      .find((e) => e.type === 'open-sidebar');
    expect((event as CustomEvent<{ section?: string }>).detail?.section).toBe(
      'classes'
    );
    dispatchSpy.mockRestore();
  });
});
