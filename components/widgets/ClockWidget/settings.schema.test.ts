import { describe, expect, it } from 'vitest';
import { validateSchema } from '@/components/settings/schema/validateSchema';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { STANDARD_COLORS } from '@/config/colors';
import { isFieldVisible } from '@/components/settings/schema/types';
import type { FieldCtx } from '@/components/settings/schema/types';
import schema from './settings.schema';

describe('clock settings schema', () => {
  it('validates with no errors', () => {
    expect(validateSchema('clock', schema).errors).toEqual([]);
  });

  it('has no default-coverage warnings (every schema key already has a WIDGET_DEFAULTS entry)', () => {
    expect(validateSchema('clock', schema).warnings).toEqual([]);
  });

  it('declares fontFamily as its only Content-tier style key', () => {
    expect(schema.styleKeys).toEqual(['fontFamily']);
  });

  // No key required backfilling: every field's front-face fallback already matches
  // WIDGET_DEFAULTS.clock.config, so this test asserts that equality directly rather
  // than a backfill (plan §4.2, §7 item 1).
  it('front-face fallbacks match WIDGET_DEFAULTS.clock.config', () => {
    const defaults = WIDGET_DEFAULTS.clock.config as Record<string, unknown>;
    expect(defaults.format24).toBe(true); // Widget.tsx: format24 = true
    expect(defaults.showSeconds).toBe(true); // Widget.tsx: showSeconds = true
    expect(defaults.clockStyle).toBe('modern'); // Widget.tsx: clockStyle = 'modern'
    expect(defaults.glow).toBe(false); // Widget.tsx: glow = false
    expect(defaults.themeColor).toBe(STANDARD_COLORS.slate); // Widget.tsx: themeColor = STANDARD_COLORS.slate
    expect(defaults.fontFamily).toBe('global'); // Widget.tsx: fontFamily = 'global'
  });
});

describe('clock face settings', () => {
  const fields = schema.groups.flatMap((g) => g.fields);
  const field = (key: string) => fields.find((f) => f.key === key);
  const ctx = (config: Record<string, unknown>, flagOn = true) =>
    ({
      config,
      widget: {} as never,
      isAdmin: false,
      canAccessFeature: () => flagOn,
      t: (k: string) => k,
    }) as FieldCtx;

  it('hides the Face control without the flag', () => {
    const face = field('clockFace');
    expect(isFieldVisible(face as never, ctx({}, false))).toBe(false);
    expect(isFieldVisible(face as never, ctx({}, true))).toBe(true);
  });

  it('offers digital, analog and both', () => {
    const face = field('clockFace') as unknown as {
      options: { value: string }[];
    };
    expect(face.options.map((o) => o.value)).toEqual([
      'digital',
      'analog',
      'both',
    ]);
  });

  it('hides the digital styles in the analog face only', () => {
    const style = field('clockStyle');
    expect(isFieldVisible(style as never, ctx({ clockFace: 'analog' }))).toBe(
      false
    );
    expect(isFieldVisible(style as never, ctx({ clockFace: 'both' }))).toBe(
      true
    );
    expect(isFieldVisible(style as never, ctx({}))).toBe(true);
  });

  it('turns off Show time and 24-hour in the analog face', () => {
    const analog = ctx({ clockFace: 'analog' });
    expect(field('showTime')?.disabledWhen?.(analog)).toBe(true);
    expect(field('format24')?.disabledWhen?.(analog)).toBe(true);
    expect(field('showTime')?.disabledWhen?.(ctx({ clockFace: 'both' }))).toBe(
      false
    );
  });

  it('lets the date and seconds go off in the analog face', () => {
    const analog = ctx({ clockFace: 'analog', showTime: false });
    expect(field('showDate')?.disabledWhen?.(analog)).toBe(false);
    expect(field('showSeconds')?.disabledWhen?.(analog)).toBe(false);
  });

  it('keeps the last-one-on rule for the digital face', () => {
    const digital = ctx({ showTime: false });
    expect(field('showDate')?.disabledWhen?.(digital)).toBe(true);
  });

  it('ignores a saved analog face when the flag is off', () => {
    const off = ctx({ clockFace: 'analog' }, false);
    expect(field('showTime')?.disabledWhen?.(off)).toBe(false);
  });
});

describe('clock face settings with a dial', () => {
  const fields = schema.groups.flatMap((g) => g.fields);
  const field = (key: string) => fields.find((f) => f.key === key);
  const ctx = (config: Record<string, unknown>) =>
    ({
      config,
      widget: {} as never,
      isAdmin: false,
      canAccessFeature: () => true,
      t: (k: string) => k,
    }) as FieldCtx;

  it('keeps Show seconds on in the both face with Show time off', () => {
    const both = ctx({ clockFace: 'both', showTime: false });
    expect(field('showSeconds')?.disabledWhen?.(both)).toBe(false);
    expect(field('showSeconds')?.disabledWhen?.(ctx({ showTime: false }))).toBe(
      true
    );
  });

  it('reads Show time as on beside a dial when the date is off', () => {
    const read = field('showTime')?.readValue;
    const both = { clockFace: 'both' as const };
    expect(read?.(ctx({ ...both, showTime: false, showDate: false }))).toBe(
      true
    );
    expect(read?.(ctx({ ...both, showTime: false }))).toBe(false);
    expect(read?.(ctx({ showTime: false, showDate: false }))).toBe(false);
  });

  it('keeps Show seconds live while time shows beside a dial', () => {
    const secs = field('showSeconds');
    const disabled = (c: Record<string, unknown>) =>
      secs?.disabledWhen?.(ctx(c)) ?? false;
    expect(disabled({ showTime: false, showDate: false })).toBe(true);
    expect(
      disabled({ clockFace: 'both', showTime: false, showDate: false })
    ).toBe(false);
  });
});
