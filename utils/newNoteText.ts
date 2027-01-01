import type { WidgetConfig } from '@/types';
import {
  AUTO_TEXT_SIZE,
  newNoteUsesAutoText,
} from '@/functions/src/shared/noteAutoText';

type Settings = Partial<WidgetConfig> | undefined;

export const newNoteText = (
  enabled: boolean,
  defaults: readonly (object | undefined)[],
  overrides: Settings
): Settings =>
  enabled && newNoteUsesAutoText(defaults, overrides)
    ? { ...overrides, textSizePreset: AUTO_TEXT_SIZE }
    : overrides;

export const withoutNoteSize = (
  enabled: boolean,
  config: Partial<WidgetConfig>
): Partial<WidgetConfig> =>
  enabled
    ? (Object.fromEntries(
        Object.entries(config).filter(
          ([key]) => key !== 'fontSize' && key !== 'textSizePreset'
        )
      ) as Partial<WidgetConfig>)
    : config;
