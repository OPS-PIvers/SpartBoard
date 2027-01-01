import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { PageStrip } from './PageStrip';

const openAt = (triggerLeft: number, windowWidth: number) => {
  vi.stubGlobal('innerWidth', windowWidth);
  render(
    <PageStrip
      pages={[
        { id: 'p1', objects: [] },
        { id: 'p2', objects: [] },
      ]}
      currentPage={0}
      onSelectPage={vi.fn()}
      onAddPage={vi.fn()}
      onRenamePage={vi.fn()}
    />
  );
  const trigger = screen.getByLabelText('Manage pages');
  vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(triggerLeft, 600, 60, 28)
  );
  fireEvent.click(trigger);
  return screen.getByTestId('drawing-page-popover').style;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PageStrip menu position', () => {
  it('lines up with its button when there is room', () => {
    expect(openAt(300, 1366).left).toBe('300px');
  });

  it('stays on a phone screen, also after the window gets narrower', () => {
    const style = openAt(216, 390);
    expect(style.left).toBe('102px');
    expect(style.width).toBe('280px');
    vi.stubGlobal('innerWidth', 360);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(style.left).toBe('72px');
  });
});
