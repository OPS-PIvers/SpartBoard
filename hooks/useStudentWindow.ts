import { useServerNow } from '@/hooks/useServerNow';
import {
  getWindowState,
  resolveEffectiveWindow,
  type AssignmentWindowState,
  type NullableWindowFields,
  type WindowFields,
} from '@/utils/assignmentWindow';
import { hasStudentWindows } from '@/functions/src/shared/studentWindow';

export interface StudentWindowGate {
  enforced: boolean;
  window: WindowFields;
  state: AssignmentWindowState;
  now: number;
}

export function useStudentWindow(
  session:
    (NullableWindowFields & { studentWindows?: unknown }) | null | undefined,
  pointer: NullableWindowFields | null | undefined
): StudentWindowGate {
  const on = !!session && hasStudentWindows(session);
  const window = on ? resolveEffectiveWindow(session, pointer) : {};
  const bounded = window.openAt !== undefined || window.closeAt !== undefined;
  const now = useServerNow(bounded ? 5000 : null);
  return {
    enforced: on && bounded,
    window,
    state: getWindowState(window, now),
    now,
  };
}
