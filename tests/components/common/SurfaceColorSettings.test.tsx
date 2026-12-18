import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { SurfaceColorSettings } from '@/components/common/SurfaceColorSettings';
import { SURFACE_COLOR_PRESETS } from '@/config/widgetAppearance';

const renderWith = (label?: string) =>
  render(
    <SurfaceColorSettings
      config={{}}
      updateConfig={vi.fn()}
      {...(label ? { label } : {})}
    />
  );

describe('SurfaceColorSettings — aria-label composition', () => {
  it('does not double the word "color" when the label already ends in it', () => {
    renderWith('Die Color');

    expect(
      screen.getByRole('radiogroup', { name: 'Die color' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Custom die color')).toBeInTheDocument();

    const swatches = screen.getAllByRole('radio');
    expect(swatches.length).toBeGreaterThan(0);
    for (const swatch of swatches) {
      const name = swatch.getAttribute('aria-label') ?? '';
      expect(name).toMatch(/^Select die color [A-Z]/);
      expect(name.toLowerCase().match(/color/g) ?? []).toHaveLength(1);
    }
  });

  it('still appends "color" for labels that do not already name one', () => {
    renderWith('Card surface');

    expect(
      screen.getByRole('radiogroup', { name: 'Card surface color' })
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('Custom card surface color')
    ).toBeInTheDocument();
  });

  it('uses the default "Surface" label when none is provided', () => {
    renderWith();

    expect(
      screen.getByRole('radiogroup', { name: 'Surface color' })
    ).toBeInTheDocument();
  });

  it('does not strip a label that is exactly "Color" down to nothing', () => {
    renderWith('Color');

    expect(
      screen.getByRole('radiogroup', { name: 'Color color' })
    ).toBeInTheDocument();
  });
});

describe('SurfaceColorSettings — radiogroup keyboard contract', () => {
  const swatchFor = (preset: { name: string }) =>
    screen.getByRole('radio', { name: `Select surface color ${preset.name}` });

  it('applies roving tabindex: selected preset=0, others=-1', () => {
    const selected = SURFACE_COLOR_PRESETS[2];
    render(
      <SurfaceColorSettings
        config={{ cardColor: selected.hex }}
        updateConfig={vi.fn()}
      />
    );

    expect(swatchFor(selected)).toHaveAttribute('tabindex', '0');
    expect(swatchFor(SURFACE_COLOR_PRESETS[0])).toHaveAttribute(
      'tabindex',
      '-1'
    );
  });

  it('moves focus AND updates config on ArrowRight/ArrowLeft/Home/End', () => {
    const updateConfig = vi.fn();
    render(
      <SurfaceColorSettings
        config={{ cardColor: SURFACE_COLOR_PRESETS[0].hex }}
        updateConfig={updateConfig}
      />
    );

    const first = swatchFor(SURFACE_COLOR_PRESETS[0]);
    const second = swatchFor(SURFACE_COLOR_PRESETS[1]);
    const lastPreset = SURFACE_COLOR_PRESETS[SURFACE_COLOR_PRESETS.length - 1];
    const last = swatchFor(lastPreset);

    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(second).toHaveFocus();
    expect(updateConfig).toHaveBeenLastCalledWith({
      cardColor: SURFACE_COLOR_PRESETS[1].hex,
    });

    fireEvent.keyDown(second, { key: 'ArrowLeft' });
    expect(first).toHaveFocus();
    expect(updateConfig).toHaveBeenLastCalledWith({
      cardColor: SURFACE_COLOR_PRESETS[0].hex,
    });

    fireEvent.keyDown(first, { key: 'End' });
    expect(last).toHaveFocus();
    expect(updateConfig).toHaveBeenLastCalledWith({
      cardColor: lastPreset.hex,
    });

    fireEvent.keyDown(last, { key: 'Home' });
    expect(first).toHaveFocus();
    expect(updateConfig).toHaveBeenLastCalledWith({
      cardColor: SURFACE_COLOR_PRESETS[0].hex,
    });
  });

  it('keeps exactly one swatch tabbable when cardColor defaults (unset)', () => {
    render(<SurfaceColorSettings config={{}} updateConfig={vi.fn()} />);

    const tabbable = screen
      .getAllByRole('radio')
      .filter((el) => el.getAttribute('tabindex') === '0');
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toBe(swatchFor(SURFACE_COLOR_PRESETS[0]));
  });

  it('keeps exactly one swatch tabbable when cardColor is a custom (non-preset) value', () => {
    render(
      <SurfaceColorSettings
        config={{ cardColor: '#123456' }}
        updateConfig={vi.fn()}
      />
    );

    const tabbable = screen
      .getAllByRole('radio')
      .filter((el) => el.getAttribute('tabindex') === '0');
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toBe(swatchFor(SURFACE_COLOR_PRESETS[0]));
  });

  it('still exposes the custom color input and opacity slider', () => {
    render(<SurfaceColorSettings config={{}} updateConfig={vi.fn()} />);
    expect(screen.getByLabelText('Custom surface color')).toBeInTheDocument();
    expect(screen.getByLabelText('Surface opacity')).toBeInTheDocument();
  });
});
