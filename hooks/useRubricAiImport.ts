// Whether this teacher can import a rubric with AI: the preview flag, the AI flag and the admin's Rubric with AI switch.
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

// A Schoology rubric is read without AI.
const RUBRIC_AI_KINDS = IMPORT_SOURCE_KINDS.filter(
  (k) => k !== 'schoology' && IMPORT_SOURCE_TARGETS[k].includes('rubric')
);

export interface RubricAiImport {
  available: boolean;
  /** An admin has the preview but the Rubric with AI switch in Import anything is off. */
  switchOff?: boolean;
  /** Asks first in a view-as tab, where the read runs as the viewed teacher. */
  confirm: () => Promise<boolean>;
}

/** Always available; for /*-dev pages that run on fixtures. */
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
