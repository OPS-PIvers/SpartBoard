import { describe, expect, it } from 'vitest';
import type { TimeToolConfig, WidgetData } from '@/types';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import type { FieldCtx } from '@/components/settings/schema/types';
import { validateSchema } from '@/components/settings/schema/validateSchema';
import { migrateWidget, targetConfigVersion } from '@/utils/migration';
import { mergeWidgetConfig } from '@/utils/widgetConfigPersistence';
import schema from './settings.schema';

const PRE_MIGRATION_FIXTURE: TimeToolConfig = {
  mode: 'timer',
  visualType: 'digital',
  duration: 600,
  elapsedTime: 600,
  isRunning: false,
  startTime: null,
  selectedSound: 'Gong',
  adjustStepSeconds: 60,
  timerEndVoiceLevel: 2,
  timerEndTrafficColor: 'yellow',
  timerEndTriggerRandom: true,
  timerEndTriggerNextUp: false,
  timerEndTriggerStationsRotate: false,
  themeColor: '#64748b',
  glow: true,
  fontFamily: 'global',
  clockStyle: 'modern',
};

const FRONT_FACE_KEYS: ReadonlyArray<keyof TimeToolConfig> = [
  'mode',
  'visualType',
  'duration',
  'elapsedTime',
  'isRunning',
  'startTime',
  'selectedSound',
  'adjustStepSeconds',
  'timerEndVoiceLevel',
  'timerEndTrafficColor',
  'timerEndTriggerRandom',
  'timerEndTriggerNextUp',
  'timerEndTriggerStationsRotate',
  'themeColor',
  'glow',
  'fontFamily',
  'clockStyle',
];

const makeWidget = (config: TimeToolConfig): WidgetData => ({
  id: 'tt-1',
  type: 'time-tool',
  x: 0,
  y: 0,
  w: 420,
  h: 400,
  z: 1,
  flipped: false,
  config,
});

describe('time-tool settings schema', () => {
  it('warns only for the timer-end toggles, which have no literal front-face fallback', () => {
    expect(validateSchema('time-tool', schema).warnings).toEqual([
      'time-tool: WIDGET_DEFAULTS.config has no default for "timerEndTriggerRandom"',
      'time-tool: WIDGET_DEFAULTS.config has no default for "timerEndTriggerStationsRotate"',
      'time-tool: WIDGET_DEFAULTS.config has no default for "timerEndTriggerNextUp"',
    ]);
  });

  it('keeps every old timer-end partner card under one section, hidden now that Connections replace them', () => {
    const ctx = (mode: string) =>
      ({
        config: { mode },
        canAccessFeature: () => true,
      }) as unknown as FieldCtx;
    const behavior = schema.groups.find((g) => g.id === 'behavior');
    const cards = (behavior?.fields ?? []).filter(
      (f) => f.type === 'partnerWidget'
    );
    expect(cards.map((f) => f.type === 'partnerWidget' && f.partner)).toEqual([
      'expectations',
      'traffic',
      'random',
      'stations',
      'nextUp',
    ]);
    for (const card of cards) {
      expect(card.section).toBe('timerEndSection');
      expect(card.visibleWhen?.(ctx('timer'))).toBe(false);
      expect(card.visibleWhen?.(ctx('stopwatch'))).toBe(false);
    }
  });

  it('hides the adjust step outside timer mode', () => {
    const field = schema.groups[1].fields[0];
    const ctx = (mode: string) => ({ config: { mode } }) as unknown as FieldCtx;
    expect(field.visibleWhen?.(ctx('timer'))).toBe(true);
    expect(field.visibleWhen?.(ctx('stopwatch'))).toBe(false);
  });

  it('has no migration steps, so configVersion is unset', () => {
    expect(schema.configVersion ?? 0).toBe(targetConfigVersion('time-tool'));
    expect(targetConfigVersion('time-tool')).toBe(0);
  });
});

describe('time-tool config migration', () => {
  it('passes the pre-migration fixture through unchanged (plus configVersion)', () => {
    const once = migrateWidget(makeWidget(PRE_MIGRATION_FIXTURE));
    expect(once.config).toEqual(PRE_MIGRATION_FIXTURE);
    expect(once.configVersion).toBe(0);
  });

  it('is idempotent', () => {
    const once = migrateWidget(makeWidget(PRE_MIGRATION_FIXTURE));
    const twice = migrateWidget(once);
    expect(twice).toEqual(once);
  });

  it('round-trips through mergeWidgetConfig without losing a front-face key', () => {
    const merged = mergeWidgetConfig(
      WIDGET_DEFAULTS['time-tool'].config,
      undefined,
      { fontFamily: 'font-mono', themeColor: '#ad2122' },
      PRE_MIGRATION_FIXTURE
    );
    const migrated = migrateWidget(makeWidget(merged as TimeToolConfig));
    for (const key of FRONT_FACE_KEYS) {
      expect(migrated.config, key).toHaveProperty(key);
    }
    expect(migrated.config).toEqual(PRE_MIGRATION_FIXTURE);
  });
});
