import { describe, expect, it } from 'vitest';
import { tokenColor, tokenHex } from '@/config/playgroundTokens';
import { recolorProps } from './recolor';
import { readWindowColorMessage } from './workingWidget/frameParams';
import { setFrameFill } from './sketchOps';
import { parseSketch } from '@/functions/src/shared/sketch/parse';

describe('Playground colours', () => {
  it('reads the colour of token and arbitrary classes', () => {
    expect(tokenColor('bg-emerald-600')).toBe('#059669');
    expect(tokenColor('border border-slate-200')).toBe('#e2e8f0');
    expect(tokenColor('text-[rgb(1_2_3)]')).toBe('rgb(1 2 3)');
    expect(tokenColor('text-sm')).toBeUndefined();
    expect(tokenColor(undefined)).toBeUndefined();
    expect(tokenHex('bg-brand-blue-primary')).toBe('#2d3f89');
    expect(tokenHex('bg-[rgb(1_2_3)]')).toBeUndefined();
  });

  it('recolours only the fields a component takes', () => {
    const button = recolorProps('Button', {
      bg: 'bg-red-600',
      textColor: 'text-white',
      border: 'border-slate-900',
    });
    expect(button.style).toEqual({
      '--pg-fill': '#dc2626',
      '--pg-text': '#ffffff',
      '--pg-border': '#0f172a',
    });
    expect(button.className).toContain('[&>*]:bg-(--pg-fill)!');
    const label = recolorProps('SettingsLabel', {
      bg: 'bg-red-600',
      textColor: 'text-teal-600',
    });
    expect(label.style).toEqual({ '--pg-text': '#0d9488' });
    expect(recolorProps('Toggle', { bg: 'bg-red-600' })).toEqual({
      className: '',
      style: {},
    });
  });

  it('accepts only a hex window colour message', () => {
    expect(
      readWindowColorMessage({
        type: 'playground-window-color',
        color: '#ffffff',
      })
    ).toEqual({ color: '#ffffff' });
    expect(
      readWindowColorMessage({
        type: 'playground-window-color',
        color: 'red; x',
      })
    ).toEqual({ color: undefined });
    expect(readWindowColorMessage({ type: 'other' })).toBeNull();
    expect(readWindowColorMessage('x')).toBeNull();
  });

  it('sets, keeps and clears a Frame fill', () => {
    const sketch = parseSketch('s', {
      frames: [{ id: 'f', fill: 'bg-amber-100' }],
    });
    expect(sketch.frames[0].fill).toBe('bg-amber-100');
    const cleared = setFrameFill(sketch, 'f', undefined);
    expect('fill' in cleared.frames[0]).toBe(false);
    expect(setFrameFill(cleared, 'f', 'bg-white').frames[0].fill).toBe(
      'bg-white'
    );
    expect(
      parseSketch('s', { frames: [{ id: 'f', fill: 'bg-white p-4' }] })
        .frames[0].fill
    ).toBeUndefined();
  });
});
