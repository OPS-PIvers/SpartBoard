import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PublishScoresModal } from '@/components/common/library/PublishScoresModal';
import { RESULTS_PROTECTION_DEFAULTS, type ResultsProtection } from '@/types';

describe('PublishScoresModal — protection toggles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function renderWithProtection(
    opts: {
      initialProtection?: ResultsProtection;
      onConfirm?: (
        visibility: string,
        protection?: ResultsProtection
      ) => Promise<void> | void;
    } = {}
  ) {
    const onConfirm = opts.onConfirm ?? vi.fn(() => undefined);
    render(
      <PublishScoresModal
        assignmentTitle="Test Quiz"
        currentVisibility={undefined}
        onClose={() => undefined}
        onConfirm={onConfirm}
        initialProtection={
          opts.initialProtection ?? RESULTS_PROTECTION_DEFAULTS
        }
        showProtection
      />
    );
    return { onConfirm };
  }

  it('renders both toggles defaulting from RESULTS_PROTECTION_DEFAULTS', () => {
    renderWithProtection();

    const watermark = screen.getByLabelText(/watermark/i);
    const tabWarning = screen.getByLabelText(/tab.?switch warning/i);

    expect(watermark).toBeChecked();
    expect(tabWarning).not.toBeChecked();
  });

  it('hides the threshold input when tab-warning toggle is off', () => {
    renderWithProtection();

    expect(
      screen.queryByLabelText(/warnings before lockout/i)
    ).not.toBeInTheDocument();
  });

  it('shows threshold input bounded [1, 10] when tab-warning enabled', () => {
    renderWithProtection();

    fireEvent.click(screen.getByLabelText(/tab.?switch warning/i));

    const threshold = screen.getByLabelText(/warnings before lockout/i);

    expect(threshold).toBeInTheDocument();
    expect(threshold).toHaveAttribute('min', '1');
    expect(threshold).toHaveAttribute('max', '10');
    expect(threshold).toHaveValue(3);
  });

  it('clamps the threshold value to [1, 10] on blur', () => {
    renderWithProtection();

    fireEvent.click(screen.getByLabelText(/tab.?switch warning/i));
    const threshold = screen.getByLabelText(/warnings before lockout/i);

    fireEvent.change(threshold, { target: { value: '99' } });
    fireEvent.blur(threshold);
    expect(threshold).toHaveValue(10);

    fireEvent.change(threshold, { target: { value: '0' } });
    fireEvent.blur(threshold);
    expect(threshold).toHaveValue(1);

    fireEvent.change(threshold, { target: { value: '5' } });
    fireEvent.blur(threshold);
    expect(threshold).toHaveValue(5);
  });

  it('lets the user clear the threshold input mid-edit without snapping back to default', () => {
    renderWithProtection();

    fireEvent.click(screen.getByLabelText(/tab.?switch warning/i));
    const threshold = screen.getByLabelText(/warnings before lockout/i);

    expect(threshold).toHaveValue(3);

    fireEvent.change(threshold, { target: { value: '' } });
    expect(threshold).toHaveValue(null);
  });

  it('submitting without blurring still honors the user’s last typed threshold', async () => {
    const onConfirm = vi.fn(() => undefined);
    renderWithProtection({ onConfirm });

    fireEvent.click(screen.getByLabelText(/tab.?switch warning/i));
    const threshold = screen.getByLabelText(/warnings before lockout/i);
    fireEvent.change(threshold, { target: { value: '5' } });

    fireEvent.click(screen.getByRole('button', { name: /publish/i }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });
    expect(onConfirm).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ tabWarningThreshold: 5 })
    );
  });

  it('submitting without blurring still clamps an out-of-range typed value', async () => {
    const onConfirm = vi.fn(() => undefined);
    renderWithProtection({ onConfirm });

    fireEvent.click(screen.getByLabelText(/tab.?switch warning/i));
    const threshold = screen.getByLabelText(/warnings before lockout/i);
    fireEvent.change(threshold, { target: { value: '99' } });

    fireEvent.click(screen.getByRole('button', { name: /publish/i }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });
    expect(onConfirm).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ tabWarningThreshold: 10 })
    );
  });

  it('passes protection to onConfirm when publishing', async () => {
    const onConfirm = vi.fn(() => undefined);
    renderWithProtection({ onConfirm });

    fireEvent.click(screen.getByRole('radio', { name: /score only/i }));

    fireEvent.click(screen.getByLabelText(/tab.?switch warning/i));
    const threshold = screen.getByLabelText(/warnings before lockout/i);
    fireEvent.change(threshold, { target: { value: '5' } });

    fireEvent.click(screen.getByRole('button', { name: /publish/i }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });
    expect(onConfirm).toHaveBeenCalledWith('score-only', {
      watermarkEnabled: true,
      tabWarningEnabled: true,
      tabWarningThreshold: 5,
    });
  });

  it('pre-fills from initialProtection prop when present', () => {
    renderWithProtection({
      initialProtection: {
        watermarkEnabled: false,
        tabWarningEnabled: true,
        tabWarningThreshold: 7,
      },
    });

    const watermark = screen.getByLabelText(/watermark/i);
    const tabWarning = screen.getByLabelText(/tab.?switch warning/i);
    const threshold = screen.getByLabelText(/warnings before lockout/i);

    expect(watermark).not.toBeChecked();
    expect(tabWarning).toBeChecked();
    expect(threshold).toHaveValue(7);
  });

  it('does NOT render the protection fieldset when showProtection is not set', () => {
    render(
      <PublishScoresModal
        assignmentTitle="VA Activity"
        currentVisibility={undefined}
        onClose={() => undefined}
        onConfirm={vi.fn()}
      />
    );

    expect(screen.queryByLabelText(/watermark/i)).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText(/tab.?switch warning/i)
    ).not.toBeInTheDocument();
  });
});
