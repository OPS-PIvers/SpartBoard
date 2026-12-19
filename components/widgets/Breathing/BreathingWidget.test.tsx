import { render, screen, fireEvent } from '@testing-library/react';
import { BreathingWidget } from './BreathingWidget';
import { WidgetData } from '@/types';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockWidget: WidgetData = {
  id: 'test-breathing',
  type: 'breathing',
  x: 0,
  y: 0,
  w: 400,
  h: 400,
  z: 1,
  flipped: false,
  config: {
    pattern: '4-4-4-4',
    visual: 'circle',
    color: '#3b82f6',
  },
};

describe('BreathingWidget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      return setTimeout(() => cb(performance.now()), 0) as unknown as number;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      clearTimeout(id);
    });

    vi.spyOn(performance, 'now').mockImplementation(() => {
      return Date.now();
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('renders initial state correctly', () => {
    render(<BreathingWidget widget={mockWidget} />);

    expect(screen.getByText('Ready')).toBeInTheDocument();

    const startButton = screen.getByLabelText('Start');
    expect(startButton).toBeInTheDocument();

    const resetButton = screen.getByLabelText('Reset');
    expect(resetButton).toBeInTheDocument();
    expect(resetButton).toBeDisabled();
  });

  it('starts breathing sequence when play is clicked', () => {
    render(<BreathingWidget widget={mockWidget} />);

    const startButton = screen.getByLabelText('Start');
    fireEvent.click(startButton);

    expect(screen.getByText('Inhale')).toBeInTheDocument();
    expect(screen.getByLabelText('Pause')).toBeInTheDocument();

    const resetButton = screen.getByLabelText('Reset');
    expect(resetButton).not.toBeDisabled();
  });

  it('resets correctly', () => {
    render(<BreathingWidget widget={mockWidget} />);

    const startButton = screen.getByLabelText('Start');
    fireEvent.click(startButton);

    expect(screen.getByText('Inhale')).toBeInTheDocument();

    const resetButton = screen.getByLabelText('Reset');
    fireEvent.click(resetButton);

    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(screen.getByLabelText('Start')).toBeInTheDocument();
  });

  it('Reset button stays enabled when paused at the exact start of a phase (progress=0, phase!=ready)', () => {
    render(<BreathingWidget widget={mockWidget} />);

    fireEvent.click(screen.getByLabelText('Start'));
    expect(screen.getByText('Inhale')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Pause'));
    expect(screen.getByLabelText('Start')).toBeInTheDocument();

    expect(screen.getByLabelText('Reset')).not.toBeDisabled();
  });
});
