import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProtractorTool } from './ProtractorTool';

describe('ProtractorTool', () => {
  it.each([
    ['right', 100, 150],
    ['left', -100, 30],
  ])('points the arm at a drag on the %s', (_side, dx, degrees) => {
    render(<ProtractorTool pixelsPerInch={100} />);
    const center = 140;
    const dy = Math.tan(Math.PI / 6) * 100;
    fireEvent(
      screen.getByRole('img'),
      new MouseEvent('pointermove', {
        bubbles: true,
        buttons: 1,
        clientX: center + dx,
        clientY: center - dy,
      })
    );
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      `Protractor showing ${degrees}°`
    );
  });
});
