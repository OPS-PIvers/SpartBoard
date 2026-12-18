import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FieldRenderer } from '@/components/settings/renderer/FieldRenderer';
import {
  makeCtx,
  widget,
} from '@/components/settings/renderer/fields/testUtils';
import type { CustomField } from '@/components/settings/schema/types';
import { STANDARD_COLORS } from '@/config/colors';
import schema from './settings.schema';

const displayGroup = schema.groups.find((g) => g.id === 'display');
if (!displayGroup) throw new Error('clock schema is missing its display group');
const dateColorField = displayGroup.fields.find(
  (f) => f.key === 'dateColor'
) as CustomField<string>;

describe('clock dateColor Custom field', () => {
  it('falls back to the current themeColor, not a fixed swatch', () => {
    const updateConfig = vi.fn();
    render(
      <FieldRenderer
        field={dateColorField}
        widget={widget}
        ctx={makeCtx({ themeColor: '#3b82f6' })}
        updateConfig={updateConfig}
      />
    );
    expect(
      screen.getByRole('radiogroup', { name: 'dateColor' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('dateColor hex value')).toHaveValue('#3b82f6');
    screen.getByRole('radio', { name: 'matchTime' }).click();
    expect(updateConfig).toHaveBeenCalledWith({ dateColor: undefined });
  });

  it('defaults the fallback to STANDARD_COLORS.slate when themeColor is unset', () => {
    render(
      <FieldRenderer
        field={dateColorField}
        widget={widget}
        ctx={makeCtx({})}
        updateConfig={vi.fn()}
      />
    );
    expect(screen.getByLabelText('dateColor hex value')).toHaveValue(
      STANDARD_COLORS.slate
    );
  });

  it('writes a concrete hex value when a preset is chosen', () => {
    const updateConfig = vi.fn();
    render(
      <FieldRenderer
        field={dateColorField}
        widget={widget}
        ctx={makeCtx({ themeColor: '#3b82f6' })}
        updateConfig={updateConfig}
      />
    );
    screen.getByRole('radio', { name: /Brand red/i }).click();
    expect(updateConfig).toHaveBeenCalledWith({ dateColor: '#ad2122' });
  });

  it('wires its root to the FieldRenderer-generated id/labelId instead of a duplicate aria-label', () => {
    render(
      <FieldRenderer
        field={dateColorField}
        widget={widget}
        ctx={makeCtx({})}
        updateConfig={vi.fn()}
      />
    );
    const labelSpan = screen.getByText('dateColor');
    const radiogroup = screen.getByRole('radiogroup', { name: 'dateColor' });
    expect(radiogroup).toHaveAttribute('aria-labelledby', labelSpan.id);
    expect(radiogroup).not.toHaveAttribute('aria-label');
  });
});
