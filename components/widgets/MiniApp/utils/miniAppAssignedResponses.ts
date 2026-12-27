import type { DocumentData } from 'firebase/firestore';
import type { MiniAppAssignment, MiniAppSubmission } from '@/types';
import type { AssignedResponse } from '@/utils/assignedStatus';
import { miniAppAssignedResponse } from '@/utils/assignedAdapters';

export function miniAppRowResponses(
  a: Pick<MiniAppAssignment, 'periodAccess'>,
  docs: readonly DocumentData[]
): AssignedResponse[] {
  const rows = Object.entries(a.periodAccess ?? {});
  const [key, row] =
    rows.find(([, r]) => r.state !== 'closed' || r.closedAt != null) ??
    rows[0] ??
    [];
  return docs.map((d) => ({
    ...miniAppAssignedResponse(
      key,
      row?.label,
      d.best as MiniAppSubmission['best'] | undefined,
      d.staffEmail as MiniAppSubmission['staffEmail']
    ),
    uid: d.studentUid as string | undefined,
    submittedAt: d.submittedAt as number | undefined,
  }));
}
