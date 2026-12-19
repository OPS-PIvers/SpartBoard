import { useAuth } from '@/context/useAuth';
import { useImportConversionSettingsState } from '@/hooks/useImportConversionSettings';
import { useViewAsOutward } from '@/hooks/useViewAsOutward';
import {
  IMPORT_SOURCE_KINDS,
  IMPORT_SOURCE_TARGETS,
  importAiOn,
  importSourceOffers,
} from '@/config/importConversion';

export const RUBRIC_AI_IMPORT_FEATURE = 'rubric-ai-import' as const;

const RUBRIC_AI_KINDS = IMPORT_SOURCE_KINDS.filter(
  (k) => k !== 'schoology' && IMPORT_SOURCE_TARGETS[k].includes('rubric')
);

export interface RubricAiImport {
  available: boolean;
  switchOff?: boolean;
  confirm: () => Promise<boolean>;
}

export const FIXTURE_RUBRIC_AI: RubricAiImport = {
  available: true,
  confirm: () => Promise.resolve(true),
};

export function useRubricAiImport(): RubricAiImport {
  const { canAccessFeature, isAdmin } = useAuth();
  const flagged =
    canAccessFeature(RUBRIC_AI_IMPORT_FEATURE) &&
    canAccessFeature('gemini-functions');
  const { settings, loaded } = useImportConversionSettingsState(flagged);
  const outward = useViewAsOutward();
  const switchedOn =
    importAiOn(settings, 'rubric') &&
    RUBRIC_AI_KINDS.some((k) => importSourceOffers(settings, k, 'rubric'));
  const available = flagged && !outward.locked && switchedOn;
  return {
    available,
    switchOff:
      flagged && loaded && !outward.locked && !switchedOn && isAdmin === true,
    confirm: async () =>
      !outward.active || (await outward.confirm('Import with AI')),
  };
}
