/** Live view of the student Grammarly switch in `admin_settings`. */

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

/** Starts the Grammarly switch listener; mounted once by the root student guard. */
export const useStudentGrammarlyBlock = grammarlyStore.useWatched;
