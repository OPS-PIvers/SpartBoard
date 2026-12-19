import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { axe } from 'jest-axe';
import type { ClassRoster } from '@/types';
import type { RosterPickerField } from '@/components/settings/schema/types';
import { makeCtx, widget } from './testUtils';

const dashboardState: {
  rosters: ClassRoster[];
  activeDashboard: { widgets: never[]; defaultRosterId?: string } | null;
  isActiveBoardReadOnly: boolean;
  viewerRosterId: null;
  updateWidget: ReturnType<typeof vi.fn>;
  updateDashboard: ReturnType<typeof vi.fn>;
  addToast: ReturnType<typeof vi.fn>;
  setViewerRoster: ReturnType<typeof vi.fn>;
} = {
  rosters: [],
  activeDashboard: { widgets: [] },
  isActiveBoardReadOnly: false,
  viewerRosterId: null,
  updateWidget: vi.fn(),
  updateDashboard: vi.fn(),
  addToast: vi.fn(),
  setViewerRoster: vi.fn(),
};

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => dashboardState,
}));

import { FieldRenderer } from '../FieldRenderer';

const STRUCTURAL_ONLY = { rules: { 'color-contrast': { enabled: false } } };

const roster = {
  id: 'r1',
  name: 'Room 12',
  driveFileId: null,
  studentCount: 2,
  createdAt: 0,
  students: [
    { id: 's1', name: 'Ada' },
    { id: 's2', name: 'Grace' },
  ],
} as unknown as ClassRoster;

const field: RosterPickerField<string> = {
  type: 'rosterPicker',
  key: 'rosterMode',
  label: 'label',
};

function renderField(
  config: Record<string, unknown>,
  updateConfig = vi.fn(),
  override: Partial<RosterPickerField<string>> = {}
) {
  return render(
    <FieldRenderer
      field={{ ...field, ...override }}
      widget={widget}
      ctx={makeCtx(config)}
      updateConfig={updateConfig}
    />
  );
}

beforeEach(() => {
  dashboardState.rosters = [];
  dashboardState.activeDashboard = { widgets: [] };
  dashboardState.updateWidget = vi.fn();
});

describe('RosterPicker field', () => {
  it('defaults to Auto with no class picked', () => {
    renderField({});
    expect(screen.getByRole('group', { name: 'Label' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'rosterAuto' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(screen.getByRole('radio', { name: 'rosterCustom' })).toHaveAttribute(
      'aria-checked',
      'false'
    );
    expect(screen.getByRole('combobox', { name: 'Class' })).toHaveValue('');
  });

  it("shows the widget's class and saves a new pick", () => {
    const other = { ...roster, id: 'r2', name: 'Room 14' };
    dashboardState.rosters = [roster, other];
    renderField({ rosterMode: 'class', rosterId: 'r1' });
    const select = screen.getByRole('combobox', { name: 'Class' });
    expect(select).toHaveValue('r1');
    fireEvent.change(select, { target: { value: 'r2' } });
    const [id, patch] = dashboardState.updateWidget.mock.calls[0] as [
      string,
      { config: { rosterId?: string } },
    ];
    expect(id).toBe(widget.id);
    expect(patch.config.rosterId).toBe('r2');
  });

  it('shows only the class picker when class-only, and drops an older typed list', () => {
    dashboardState.rosters = [roster];
    renderField({ rosterMode: 'custom', names: 'Ada\nGrace' }, vi.fn(), {
      classOnlyWhen: () => true,
    });
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Class' }), {
      target: { value: 'r1' },
    });
    const [, patch] = dashboardState.updateWidget.mock.calls[0] as [
      string,
      { config: Record<string, unknown> },
    ];
    expect(patch.config).toMatchObject({
      rosterId: 'r1',
      rosterMode: 'class',
      names: '',
    });
  });

  it('looks disabled inside an ancestor <fieldset disabled> (read-only drawer)', () => {
    render(
      <fieldset disabled>
        <FieldRenderer
          field={field}
          widget={widget}
          ctx={makeCtx({ rosterMode: 'class' })}
          updateConfig={vi.fn()}
        />
      </fieldset>
    );
    const radio = screen.getByRole('radio', { name: 'rosterAuto' });
    expect(radio).toBeDisabled();
    expect(radio.className).toContain('disabled:opacity-50');
    expect(radio.className).toContain('disabled:cursor-not-allowed');
  });

  it('hides the class picker in Custom mode', () => {
    dashboardState.rosters = [roster];
    renderField({ rosterMode: 'custom' });
    expect(screen.getByRole('radio', { name: 'rosterCustom' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(screen.queryByRole('combobox', { name: 'Class' })).toBeNull();
  });

  it('writes the picked mode through onChange', () => {
    const updateConfig = vi.fn();
    renderField({ rosterMode: 'class' }, updateConfig);
    fireEvent.click(screen.getByRole('radio', { name: 'rosterCustom' }));
    expect(updateConfig).toHaveBeenCalledWith({ rosterMode: 'custom' });
  });

  it('keeps one tab stop and moves selection with arrow keys', () => {
    const updateConfig = vi.fn();
    renderField({ rosterMode: 'class' }, updateConfig);
    const radios = screen.getAllByRole('radio');
    expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
    const auto = screen.getByRole('radio', { name: 'rosterAuto' });
    auto.focus();
    fireEvent.keyDown(auto, { key: 'ArrowRight' });
    expect(updateConfig).toHaveBeenCalledWith({ rosterMode: 'custom' });
    expect(screen.getByRole('radio', { name: 'rosterCustom' })).toHaveFocus();
  });

  it('honours disabled', () => {
    renderField({ rosterMode: 'class' }, vi.fn(), {
      disabledWhen: () => true,
    });
    screen.getAllByRole('radio').forEach((r) => expect(r).toBeDisabled());
  });

  it('has no structural axe violations', async () => {
    dashboardState.rosters = [roster];
    const { container } = renderField({ rosterMode: 'class' });
    expect(await axe(container, STRUCTURAL_ONLY)).toHaveNoViolations();
  });
});
