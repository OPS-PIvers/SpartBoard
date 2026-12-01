import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import { SectionsField, StarterItemsField } from './settingsFields';

const saveWidgetPreset = vi.fn();
let savedWidgetPresets: Record<string, unknown> = {};
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ savedWidgetPresets, saveWidgetPreset }),
}));

let latest: Record<string, unknown> = {};
const Harness: React.FC<{
  initial: Record<string, unknown>;
  Field: React.FC<{ ctx: CustomRenderCtx }>;
}> = ({ initial, Field }) => {
  const [config, setConfig] = useState(initial);
  const ctx = {
    config,
    updateConfig: (updates: Record<string, unknown>) => {
      latest = { ...config, ...updates };
      setConfig(latest);
    },
    t: (key: string) => key,
    id: 'f',
    labelId: 'f-label',
    widget: { id: 'w1', type: 'need-do-put-then' },
  } as unknown as CustomRenderCtx;
  return <Field ctx={ctx} />;
};

describe('Need Do Put Then redesign settings', () => {
  it('writes a column title and hides it', async () => {
    const user = userEvent.setup();
    render(<Harness initial={{}} Field={SectionsField} />);
    await user.type(screen.getAllByRole('textbox')[0], 'Materials');
    expect(latest.sections).toEqual({ need: { title: 'Materials' } });
    await user.click(screen.getAllByRole('switch')[0]);
    expect(latest.sections).toEqual({
      need: { title: 'Materials', showTitle: false },
    });
    await user.clear(screen.getAllByRole('textbox')[0]);
    expect(latest.sections).toEqual({ need: { showTitle: false } });
  });

  it('saves and restores starting items', async () => {
    const user = userEvent.setup();
    const tile = { id: 'a', label: 'Pencil', icon: 'Pencil', color: '#000' };
    savedWidgetPresets = {
      'need-do-put-then': { starterItems: { doItems: ['Saved step'] } },
    };
    render(
      <Harness
        initial={{ needItems: [{ ...tile, checked: true }], doItems: ['Now'] }}
        Field={StarterItemsField}
      />
    );
    await user.click(
      screen.getByText('widgetSettings.need-do-put-then.saveStarterItems')
    );
    expect(saveWidgetPreset).toHaveBeenCalledWith('need-do-put-then', {
      starterItems: {
        needItems: [tile],
        doItems: ['Now'],
        putItems: null,
        thenItems: null,
      },
    });
    await user.click(
      screen.getByText('widgetSettings.need-do-put-then.useStarterItems')
    );
    expect(latest.doItems).toEqual(['Saved step']);
  });
});
