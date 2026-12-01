import { defineSettings } from '@/components/settings/schema/defineSettings';
import type { QuizConfig } from '@/types';

// Assign rules live on each assignment and start from the teacher's last choices, so the drawer has no fields.
export default defineSettings<QuizConfig>({
  groups: [],
});
