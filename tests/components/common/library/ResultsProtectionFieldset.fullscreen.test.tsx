import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '@/context/AuthContextValue';
import { ResultsProtectionFieldset } from '@/components/common/library/ResultsProtectionFieldset';
import { RESULTS_PROTECTION_DEFAULTS, type ResultsProtection } from '@/types';

const renderWith = (flagOn: boolean, onChange = vi.fn()) =>
  render(
    <AuthContext.Provider
      value={
        {
          canAccessFeature: (f: string) => flagOn && f === 'results-fullscreen',
        } as never
      }
    >
      <ResultsProtectionFieldset
        value={RESULTS_PROTECTION_DEFAULTS}
        onChange={onChange}
      />
    </AuthContext.Provider>
  );

describe('ResultsProtectionFieldset Require fullscreen', () => {
  it('is hidden without the results-fullscreen preview', () => {
    renderWith(false);
    expect(screen.queryByText('Require fullscreen')).toBeNull();
  });

  it('is hidden in a host with no sign-in', () => {
    render(
      <ResultsProtectionFieldset
        value={RESULTS_PROTECTION_DEFAULTS}
        onChange={vi.fn()}
      />
    );
    expect(screen.queryByText('Require fullscreen')).toBeNull();
  });

  it('writes fullscreenRequired when checked', () => {
    const onChange = vi.fn<(next: ResultsProtection) => void>();
    renderWith(true, onChange);
    fireEvent.click(screen.getByText('Require fullscreen'));
    expect(onChange).toHaveBeenCalledWith({
      ...RESULTS_PROTECTION_DEFAULTS,
      fullscreenRequired: true,
    });
  });

  it('clears a saved Require fullscreen once the teacher can no longer see it', () => {
    const onChange = vi.fn<(next: ResultsProtection) => void>();
    render(
      <ResultsProtectionFieldset
        value={{ ...RESULTS_PROTECTION_DEFAULTS, fullscreenRequired: true }}
        onChange={onChange}
      />
    );
    expect(onChange).toHaveBeenCalledWith({
      ...RESULTS_PROTECTION_DEFAULTS,
      fullscreenRequired: false,
    });
  });
});
