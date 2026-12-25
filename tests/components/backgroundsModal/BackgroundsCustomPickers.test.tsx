import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BackgroundsCustomColorPicker } from '@/components/backgroundsModal/BackgroundsCustomColorPicker';
import { BackgroundsCustomGradientPicker } from '@/components/backgroundsModal/BackgroundsCustomGradientPicker';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ setBackground: vi.fn() }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ recordRecentBackground: vi.fn() }),
}));

describe('custom background pickers on open', () => {
  it('shows the board custom colour as applied', () => {
    render(<BackgroundsCustomColorPicker activeBackground="custom:#ff0000" />);
    expect(screen.getByLabelText<HTMLInputElement>('Custom Color').value).toBe(
      '#ff0000'
    );
    expect(screen.getByRole('button', { name: 'Applied' })).toBeDisabled();
  });

  it('expands a short custom colour', () => {
    render(<BackgroundsCustomColorPicker activeBackground="custom:#0f0" />);
    expect(screen.getByLabelText<HTMLInputElement>('Custom Color').value).toBe(
      '#00ff00'
    );
  });

  it('shows the board custom gradient as applied', () => {
    render(
      <BackgroundsCustomGradientPicker activeBackground="custom:linear-gradient(90deg, #ff0000, #00ff00)" />
    );
    expect(screen.getByLabelText<HTMLInputElement>('Start').value).toBe(
      '#ff0000'
    );
    expect(screen.getByLabelText<HTMLInputElement>('End').value).toBe(
      '#00ff00'
    );
    expect(screen.getByRole('button', { name: 'Applied' })).toBeDisabled();
  });
});
