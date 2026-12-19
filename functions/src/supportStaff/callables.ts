import { onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import { ALLOWED_ORIGINS } from '../classlinkShared';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
} from '../secrets';
import {
  loadClassStudentIds,
  loadTaughtClassEnrollment,
  loadTeacherClassIds,
} from '../studentIdentity';
import { assertViewAsAllowed } from '../viewAsGuard';
import { fetchSupportStaffStudent } from './adminRouteCallables';
import {
  handleAddSupportStaff,
  handleListSupportStaff,
  handleListSupportStaffLog,
  handleRemoveSupportStaff,
  handleRosterDeleted,
  handleSuggestSupportStaffStudents,
  type SupportStaffCaller,
  type SupportStaffDeps,
} from './teacherRoute';

const creds = () => ({
  classlinkClientId: CLASSLINK_CLIENT_ID.value(),
  classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
  tenantUrl: CLASSLINK_TENANT_URL.value(),
});

const MAX_STAFF_CLASSES = 30;

async function staffClassStudents(
  staffEmail: string,
  skipClassId: string
): Promise<Set<string> | null> {
  const classIds = await loadTeacherClassIds(staffEmail, creds());
  if (!classIds) return null;
  const ids = [...classIds].filter((id) => id !== skipClassId);
  const lists = await Promise.all(
    ids
      .slice(0, MAX_STAFF_CLASSES)
      .map((id) => loadClassStudentIds(id, creds()))
  );
  return new Set(lists.flatMap((l) => [...l]));
}

const liveDeps: SupportStaffDeps = {
  now: () => Date.now(),
  taughtClassEnrollment: (email, classId) =>
    loadTaughtClassEnrollment(email, classId, creds()),
  mockClassesOpen: () => process.env.GCLOUD_PROJECT === 'spartboard-dev',
  staffClassStudents,
  fetchStudent: fetchSupportStaffStudent,
};

function callerOf(request: CallableRequest): SupportStaffCaller | null {
  const auth = request.auth;
  if (!auth) return null;
  return {
    uid: auth.uid,
    email: auth.token.email ?? null,
    emailVerified: auth.token.email_verified === true,
    anonymous: auth.token.firebase?.sign_in_provider === 'anonymous',
    studentRole: auth.token.studentRole === true,
    claims: auth.token,
  };
}

const OPTIONS = {
  memory: '256MiB' as const,
  timeoutSeconds: 120,
  secrets: [CLASSLINK_CLIENT_ID, CLASSLINK_CLIENT_SECRET, CLASSLINK_TENANT_URL],
  cors: ALLOWED_ORIGINS,
  invoker: 'public' as const,
};

export const addSupportStaffV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { outward: true });
  return handleAddSupportStaff(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const removeSupportStaffV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request);
  return handleRemoveSupportStaff(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const suggestSupportStaffStudentsV1 = onCall(
  OPTIONS,
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    return handleSuggestSupportStaffStudents(
      admin.firestore(),
      callerOf(request),
      request.data,
      liveDeps
    );
  }
);

export const listSupportStaffV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { read: true });
  return handleListSupportStaff(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const listSupportStaffLogV1 = onCall(OPTIONS, async (request) => {
  await assertViewAsAllowed(request, { read: true });
  return handleListSupportStaffLog(
    admin.firestore(),
    callerOf(request),
    request.data,
    liveDeps
  );
});

export const supportStaffRosterDeleted = onDocumentDeleted(
  { document: 'users/{uid}/rosters/{rosterId}', maxInstances: 10 },
  async (event) => {
    const { uid, rosterId } = event.params;
    const email = await admin
      .auth()
      .getUser(uid)
      .then((u) => (u.email ?? '').toLowerCase())
      .catch(() => '');
    await handleRosterDeleted(
      admin.firestore(),
      uid,
      rosterId,
      email,
      Date.now()
    );
  }
);
