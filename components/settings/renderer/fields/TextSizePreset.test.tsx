import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FieldRenderer } from '../FieldRenderer';
import type { TextSizePresetField } from '@/components/settings/schema/types';
import { makeCtx, widget } from './testUtils';

const field: TextSizePresetField<string> = {
  type: 'textSizePreset',
  key: 'textSizePreset',
  label: 'label',
};

describe('TextSizePreset field', () => {
  it('shows the current preset on the slider', () => {
    const ctx = makeCtx({ textSizePreset: 'large' });
    render(
      <FieldRenderer
        field={field}
        widget={widget}
        ctx={ctx}
        updateConfig={vi.fn()}
      />
    );
    expect(screen.getByRole('slider')).toHaveAttribute(
      'aria-valuetext',
      'Large'
    );
  });

  it('derives the selected preset from a legacy scaleMultiplier when textSizePreset is unset', () => {
    const ctx = makeCtx({ scaleMultiplier: 1.5 });
    render(
      <FieldRenderer
        field={field}
        widget={widget}
        ctx={ctx}
        updateConfig={vi.fn()}
      />
    );
    expect(screen.getByRole('slider')).toHaveAttribute(
      'aria-valuetext',
      'X-Large'
    );
  });

  it.each([
    [0.5, 'Small'],
    [0.92, 'Small'],
    [0.93, 'Medium'],
    [1, 'Medium'],
    [1.09, 'Medium'],
    [1.1, 'Large'],
    [1.31, 'Large'],
    [1.32, 'X-Large'],
    [2, 'X-Large'],
  ])('maps a legacy scaleMultiplier of %s to the %s preset', (scale, label) => {
    const ctx = makeCtx({ scaleMultiplier: scale });
    render(
      <FieldRenderer
        field={field}
        widget={widget}
        ctx={ctx}
        updateConfig={vi.fn()}
      />
    );
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', label);
  });

  it('prefers an explicit textSizePreset over a stale legacy scaleMultiplier', () => {
    const ctx = makeCtx({ textSizePreset: 'small', scaleMultiplier: 1.5 });
    render(
      <FieldRenderer
        field={field}
        widget={widget}
        ctx={ctx}
        updateConfig={vi.fn()}
      />
    );
    expect(screen.getByRole('slider')).toHaveAttribute(
      'aria-valuetext',
      'Small'
    );
  });

  it('calls updateConfig with the field key on selection', () => {
    const ctx = makeCtx({});
    const updateConfig = vi.fn();
    render(
      <FieldRenderer
        field={field}
        widget={widget}
        ctx={ctx}
        updateConfig={updateConfig}
      />
    );
    fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } });
    expect(updateConfig).toHaveBeenCalledWith({ textSizePreset: 'x-large' });
  });

  it('honours disabled', () => {
    const field2: TextSizePresetField<string> = {
      ...field,
      disabledWhen: () => true,
    };
    const ctx = makeCtx({});
    render(
      <FieldRenderer
        field={field2}
        widget={widget}
        ctx={ctx}
        updateConfig={vi.fn()}
      />
    );
    expect(screen.getByRole('slider')).toBeDisabled();
  });
});
