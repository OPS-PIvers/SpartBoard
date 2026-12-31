import { auth } from '@/config/firebase';
import type {
  SupportRunAction,
  SupportRunMark,
} from '@/functions/src/shared/supportStaff';
import { getServerNow } from '@/utils/serverTime';

export function teacherActionMark(action: SupportRunAction): SupportRunMark {
  const name = auth.currentUser?.displayName?.trim() ?? '';
  return {
    action,
    at: getServerNow(),
    byName: name.length > 0 ? name : 'Teacher',
  };
}
