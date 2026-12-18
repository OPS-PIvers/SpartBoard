import React, { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import type { WidgetData } from '@/types';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import { CustomRosterField } from './CustomRosterField';

const t = ((key: string, options?: Record<string, unknown>): string =>
  typeof options?.defaultValue === 'string'
    ? options.defaultValue
    : key) as CustomRenderCtx['t'];

const widget: WidgetData = {
  id: 'w1',
  type: 'lunchCount',
  x: 0,
  y: 0,
  w: 400,
  h: 300,
  z: 1,
  flipped: false,
  config: {},
};

const baseProps = {
  widget,
  t,
  isAdmin: false,
  canAccessFeature: () => true,
  canAccessWidget: () => true,
  id: 'lunch-roster',
  labelId: 'lunch-roster-label',
} satisfies Partial<CustomRenderCtx>;

const Harness: React.FC<{ initialRoster: string[] }> = ({ initialRoster }) => {
  const [roster, setRoster] = useState<string[]>(initialRoster);
  return (
    <CustomRosterField
      {...baseProps}
      config={{ roster }}
      updateConfig={(patch) =>
        setRoster((patch.roster as string[] | undefined) ?? [])
      }
    />
  );
};

describe('CustomRosterField', () => {
  it('keeps a newly-typed blank line so the cursor can move to a new roster entry', () => {
    render(<Harness initialRoster={['Alice']} />);
    const textarea = screen.getByRole<HTMLTextAreaElement>('textbox');

    fireEvent.change(textarea, { target: { value: 'Alice\n' } });

    expect(textarea.value).toBe('Alice\n');
  });

  it('does not silently merge a second typed name onto the first line', () => {
    render(<Harness initialRoster={['Alice']} />);
    const textarea = screen.getByRole<HTMLTextAreaElement>('textbox');

    for (const char of ['\n', 'B', 'o', 'b']) {
      fireEvent.change(textarea, { target: { value: textarea.value + char } });
    }
    fireEvent.blur(textarea);

    expect(textarea.value).toBe('Alice\nBob');
  });
});
