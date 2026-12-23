import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FieldRenderer } from '../FieldRenderer';
import type { FontFamilyField } from '@/components/settings/schema/types';
import { makeCtx, widget } from './testUtils';

const field: FontFamilyField<string> = {
  type: 'fontFamily',
  key: 'fontFamily',
  label: 'label',
};

describe('FontFamily field', () => {
  it('shows the current font on the dropdown', () => {
    const ctx = makeCtx({ fontFamily: 'font-serif' });
    render(
      <FieldRenderer
        field={field}
        widget={widget}
        ctx={ctx}
        updateConfig={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { expanded: false })).toHaveTextContent(
      'Serif'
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
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    fireEvent.click(screen.getByRole('option', { name: 'Serif' }));
    expect(updateConfig).toHaveBeenCalledWith({ fontFamily: 'font-serif' });
  });

  it('clears back to undefined when Default is chosen', () => {
    const ctx = makeCtx({ fontFamily: 'font-serif' });
    const updateConfig = vi.fn();
    render(
      <FieldRenderer
        field={field}
        widget={widget}
        ctx={ctx}
        updateConfig={updateConfig}
      />
    );
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    fireEvent.click(screen.getByRole('option', { name: 'Default' }));
    expect(updateConfig).toHaveBeenCalledWith({ fontFamily: undefined });
  });

  it('honours disabled', () => {
    const field2: FontFamilyField<string> = {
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
    expect(screen.getByRole('button', { expanded: false })).toBeDisabled();
  });
});
