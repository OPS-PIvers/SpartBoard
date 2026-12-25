// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { migrateWidget } from '@/utils/migration';
import { mergeWidgetConfig } from '@/utils/widgetConfigPersistence';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import type { TextConfig, WidgetData } from '@/types';

const PRE_MIGRATION_CONFIG: TextConfig = {
  content: '<p>Hello class!</p>',
  bgColor: '#fef9c3',
  fontSize: 18,
  fontFamily: 'global',
  fontColor: '#334155',
  verticalAlign: 'center',
};

function makeWidget(config: TextConfig): WidgetData {
  return {
    id: 'w1',
    type: 'text',
    x: 0,
    y: 0,
    w: 400,
    h: 300,
    z: 1,
    config,
  } as WidgetData;
}

describe('text widget config migration', () => {
  it('round-trips through mergeWidgetConfig + migrateWidget without losing a key the front face reads', () => {
    const saved: Partial<TextConfig> = {
      fontFamily: PRE_MIGRATION_CONFIG.fontFamily,
      fontColor: PRE_MIGRATION_CONFIG.fontColor,
    };
    const boardOverride: Partial<TextConfig> = {
      content: PRE_MIGRATION_CONFIG.content,
      bgColor: PRE_MIGRATION_CONFIG.bgColor,
      fontSize: PRE_MIGRATION_CONFIG.fontSize,
      verticalAlign: PRE_MIGRATION_CONFIG.verticalAlign,
    };
    const merged = mergeWidgetConfig(
      WIDGET_DEFAULTS.text.config,
      undefined,
      saved,
      boardOverride
    );
    const migrated = migrateWidget(makeWidget(merged as TextConfig));
    const config = migrated.config as TextConfig;

    expect(config.content).toBe(PRE_MIGRATION_CONFIG.content);
    expect(config.bgColor).toBe(PRE_MIGRATION_CONFIG.bgColor);
    expect(config.fontSize).toBe(PRE_MIGRATION_CONFIG.fontSize);
    expect(config.fontFamily).toBe(PRE_MIGRATION_CONFIG.fontFamily);
    expect(config.fontColor).toBe(PRE_MIGRATION_CONFIG.fontColor);
    expect(config.verticalAlign).toBe(PRE_MIGRATION_CONFIG.verticalAlign);
  });
});
