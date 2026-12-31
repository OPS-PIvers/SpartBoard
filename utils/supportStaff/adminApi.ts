import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type {
  SupportStaffCaseloadRow,
  SupportStaffRequestRow,
  SupportStaffTeacherNotice,
} from '@/functions/src/shared/supportStaff';

const call = <Req, Res>(name: string) =>
  httpsCallable<Req, Res>(functions, name, { timeout: 120_000 });

export interface CaseloadStudentHit {
  sourcedId: string;
  name: string;
  grade: string | null;
}

export const findCaseloadStudents = (query: string) =>
  call<{ query: string }, { students: CaseloadStudentHit[] }>(
    'findSupportStaffStudentsV1'
  )({ query }).then((r) => r.data.students);

export const suggestCaseload = (staffEmail: string) =>
  call<
    { staffEmail: string },
    { students: CaseloadStudentHit[]; classLink: boolean }
  >('suggestSupportStaffCaseloadV1')({ staffEmail }).then((r) => r.data);

interface CaseloadPage {
  entries: SupportStaffCaseloadRow[];
  notice: SupportStaffTeacherNotice;
  district: boolean;
  nextCursor?: string | null;
  partial?: boolean;
}

const MAX_CASELOAD_PAGES = 40;

export const listCaseload = async () => {
  const page = call<{ after?: string }, CaseloadPage>(
    'listSupportStaffCaseloadV1'
  );
  const first = (await page({})).data;
  const entries = [...first.entries];
  let after = first.nextCursor ?? null;
  let truncated = false;
  let partial = first.partial === true;
  for (let i = 1; after; i += 1) {
    if (i >= MAX_CASELOAD_PAGES) {
      truncated = true;
      break;
    }
    try {
      const next = (await page({ after })).data;
      entries.push(...next.entries);
      after = next.nextCursor ?? null;
      partial = partial || next.partial === true;
    } catch {
      truncated = true;
      break;
    }
  }
  return {
    entries,
    notice: first.notice,
    district: first.district,
    truncated,
    partial,
  };
};

export const addCaseload = (input: {
  staffEmail: string;
  studentSourcedId: string;
}) =>
  call<
    typeof input,
    { id: string; created: boolean; expanded: boolean; classes: number }
  >('addSupportStaffCaseloadV1')(input).then((r) => r.data);

export const removeCaseload = (id: string) =>
  call<{ id: string }, { removed: number }>('removeSupportStaffCaseloadV1')({
    id,
  }).then((r) => r.data);

export const listSupportStaffRequests = () =>
  call<Record<string, never>, { requests: SupportStaffRequestRow[] }>(
    'listSupportStaffRequestsV1'
  )({}).then((r) => r.data.requests);

export const respondSupportStaffRequests = (input: {
  grantIds: string[];
  decision: 'approve' | 'decline' | 'dismiss';
}) =>
  call<typeof input, { changed: number }>('respondSupportStaffRequestsV1')(
    input
  ).then((r) => r.data);

export const setTeacherNotice = (teacherNotice: SupportStaffTeacherNotice) =>
  call<{ teacherNotice: SupportStaffTeacherNotice }, unknown>(
    'setSupportStaffNoticeV1'
  )({ teacherNotice });
