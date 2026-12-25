import { useAdminSettingsDoc } from '@/hooks/useAdminSettingsDoc';
import {
  DEFAULT_IMPORT_CONVERSION_SETTINGS,
  IMPORT_CONVERSION_SETTINGS_DOC,
  normalizeImportConversionSettings,
  type ImportConversionSettings,
} from '@/config/importConversion';

export function useImportConversionSettings(
  enabled: boolean = true
): ImportConversionSettings {
  return useImportConversionSettingsState(enabled).settings;
}

export function useImportConversionSettingsState(enabled: boolean = true): {
  settings: ImportConversionSettings;
  loaded: boolean;
} {
  return useAdminSettingsDoc(
    IMPORT_CONVERSION_SETTINGS_DOC,
    normalizeImportConversionSettings,
    DEFAULT_IMPORT_CONVERSION_SETTINGS,
    enabled
  );
}
