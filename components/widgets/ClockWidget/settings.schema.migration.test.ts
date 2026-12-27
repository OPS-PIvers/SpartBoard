import { describe, expect, it } from 'vitest';
import { migrateWidget } from '@/utils/migration';
import { mergeWidgetConfig } from '@/utils/widgetConfigPersistence';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import type { ClockConfig, WidgetData } from '@/types';

const clockDefaults = WIDGET_DEFAULTS.clock.config as ClockConfig;

const baseWidget = (config: unknown): WidgetData =>
  ({
    id: 'w1',
    type: 'clock',
    x: 0,
    y: 0,
    w: 280,
    h: 140,
    z: 1,
    config,
  }) as WidgetData;

describe('clock config migration', () => {
  it('round-trips through mergeWidgetConfig + migrateWidget without losing a key the front face reads', () => {
    const merged = mergeWidgetConfig(
      WIDGET_DEFAULTS.clock.config,
      undefined,
      { fontFamily: 'font-patrick-hand' },
      undefined
    );
    const migrated = migrateWidget(baseWidget(merged));
    const config = migrated.config as ClockConfig;
    expect(config.fontFamily).toBe('font-patrick-hand');
    expect(config.format24).toBe(true);
    expect(config.showSeconds).toBe(true);
    expect(config.clockStyle).toBe('modern');
    expect(config.themeColor).toBe(clockDefaults.themeColor);
    expect(config.glow).toBe(false);
    expect(migrated.configVersion).toBe(0);
  });
});
