import {
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import type {
  AssignmentAudience,
  AudienceSessionFields,
  StaffResponseFields,
} from '@/types';

export type { AssignmentAudience };

export const STAFF_AUDIENCE_FEATURE = 'staff-audience' as const;

export const STAFF_EMAIL_DOMAIN = 'orono.k12.mn.us';

export interface StaffIdentity {
  staffEmail: string;
  staffName: string;
}

type StaffAudienceFields = AudienceSessionFields;

export const isStaffAudience = (
  session: StaffAudienceFields | null | undefined
): boolean => session?.audience === 'staff';

export const audienceSessionFields = (
  audience: AssignmentAudience | undefined
): StaffAudienceFields => (audience === 'staff' ? { audience: 'staff' } : {});

export const isDistrictStaffEmail = (email: string | null | undefined) => {
  const [local, domain, ...rest] = (email ?? '')
    .trim()
    .toLowerCase()
    .split('@');
  return !!local && domain === STAFF_EMAIL_DOMAIN && rest.length === 0;
};

export async function readStaffIdentity(
  user: User | null
): Promise<StaffIdentity | null> {
  if (!user || user.isAnonymous) return null;
  const { claims } = await user.getIdTokenResult();
  const email = typeof claims.email === 'string' ? claims.email : '';
  if (
    claims.email_verified !== true ||
    claims.studentRole === true ||
    claims.pinLogin === true ||
    !isDistrictStaffEmail(email)
  ) {
    return null;
  }
  return {
    staffEmail: email.toLowerCase(),
    staffName: typeof claims.name === 'string' ? claims.name : '',
  };
}

export async function signInAsStaff(auth: Auth): Promise<StaffIdentity> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    hd: STAFF_EMAIL_DOMAIN,
    prompt: 'select_account',
  });
  const { user } = await signInWithPopup(auth, provider);
  const identity = await readStaffIdentity(user);
  if (!identity) {
    await signOut(auth);
    throw new Error('not-district-staff');
  }
  await enrollStaffMember(auth);
  return identity;
}

export async function enrollStaffMember(auth: Auth): Promise<void> {
  await httpsCallable(
    getFunctions(auth.app),
    'resolveOrgForUser'
  )({}).catch((err: unknown) =>
    console.warn('[staffAudience] org enrol failed:', err)
  );
}

export const staffResponseFields = (
  identity: StaffIdentity | null | undefined
): StaffResponseFields =>
  identity
    ? { staffEmail: identity.staffEmail, staffName: identity.staffName }
    : {};

export const staffDisplayName = (
  row: StaffResponseFields | null | undefined
): string | null => {
  if (!row?.staffEmail) return null;
  const name = row.staffName?.trim();
  if (name) return name;
  return row.staffEmail;
};

export const staffResultsLabel = (
  row: StaffResponseFields | null | undefined
): string | null => {
  if (!row?.staffEmail) return null;
  const name = row.staffName?.trim();
  return name ? `${name} (${row.staffEmail})` : row.staffEmail;
};

export const hasStaffRows = (
  rows: readonly (StaffResponseFields | null | undefined)[]
): boolean => rows.some((r) => !!r?.staffEmail);

export const FLASHCARD_STAFF_PARAM = 'staff';

export const flashcardAssignmentUrl = (
  sessionId: string,
  audience: AssignmentAudience | undefined
): string =>
  `${window.location.origin}/flashcards/a/${sessionId}${
    audience === 'staff' ? `?${FLASHCARD_STAFF_PARAM}=1` : ''
  }`;
