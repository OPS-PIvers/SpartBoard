import { auth } from '@/config/firebase';
import type {
  SupportRunAction,
  SupportRunMark,
} from '@/utils/supportStaff/contract';
import { getServerNow } from '@/utils/serverTime';

/** The teacher's own step on a student's attempt, shown in the monitor row menu as "Reopened by Pat Lee". */
export function teacherActionMark(action: SupportRunAction): SupportRunMark {
  const name = auth.currentUser?.displayName?.trim() ?? '';
  return {
    action,
    at: getServerNow(),
    byName: name.length > 0 ? name : 'Teacher',
  };
}
