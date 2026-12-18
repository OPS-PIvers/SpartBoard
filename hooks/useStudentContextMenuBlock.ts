import {
  createAdminSwitchStore,
  type AdminSwitchState,
} from '@/hooks/createAdminSwitchStore';
import {
  STUDENT_GRAMMARLY_SETTINGS_DOC,
  normalizeStudentGrammarlySettings,
} from '@/config/studentContextMenu';

export type StudentGrammarlyBlockState = AdminSwitchState;

const grammarlyStore = createAdminSwitchStore(
  STUDENT_GRAMMARLY_SETTINGS_DOC,
  (raw) => normalizeStudentGrammarlySettings(raw).enabled
);

export const useStudentGrammarlyBlock = grammarlyStore.useWatched;
