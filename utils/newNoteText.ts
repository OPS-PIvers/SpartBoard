import type { WidgetConfig } from '@/types';
import {
  AUTO_TEXT_SIZE,
  newNoteUsesAutoText,
} from '@/functions/src/shared/noteAutoText';

type Settings = Partial<WidgetConfig> | undefined;

export const newNoteText = (
  enabled: boolean,
  savedByTeacher: object | undefined,
  overrides: Settings
): Settings =>
  enabled && newNoteUsesAutoText(savedByTeacher, overrides)
    ? { ...overrides, textSizePreset: AUTO_TEXT_SIZE }
    : overrides;

export const withoutNoteSize = (
  enabled: boolean,
  config: Partial<WidgetConfig>
): Partial<WidgetConfig> =>
  enabled
    ? Object.fromEntries(
        Object.entries(config).filter(
          ([key]) => key !== 'fontSize' && key !== 'textSizePreset'
        )
      )
    : config;

type Values = Record<string, unknown>;

export const newNoteStyleDefaults = (
  enabled: boolean,
  widgetDefaults: object | undefined,
  buildingConfig: object | undefined,
  saved: object | undefined
) => {
  const layers = {
    widgetDefaults: widgetDefaults as Values | undefined,
    buildingConfig: buildingConfig as Values | undefined,
    saved: saved as Values | undefined,
  };
  if (!enabled || !newNoteUsesAutoText(saved, undefined)) return layers;
  return {
    ...layers,
    buildingConfig: {
      ...layers.buildingConfig,
      textSizePreset: AUTO_TEXT_SIZE,
    },
  };
};
