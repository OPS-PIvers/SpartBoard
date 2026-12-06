/**
 * `getClassLinkRosterV1` — fetches the calling teacher's ClassLink OneRoster
 * classes and per-class students (F12 split out of the old monolithic
 * `index.ts`). Held in memory only; nothing is persisted.
 */
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import axios, { AxiosError } from 'axios';
import {
  ALLOWED_ORIGINS,
  CLASSLINK_FUNCTION_TIMEOUT_SECONDS,
  CLASSLINK_TIMEOUT_MS,
  ONEROSTER_BASE,
  getOAuthHeaders,
  isSafeEmailForOneRosterFilter,
  type ClassLinkClass,
  type ClassLinkStudent,
} from './classlinkShared';
import { chunk } from './utils/chunk';
import {
  isOneRosterStaff,
  type OneRosterUserWithRole,
} from './studentEmailIdentity';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
} from './secrets';
import './functionsInit';
import { assertViewAsAllowed } from './viewAsGuard';
import * as admin from './firebaseAdmin';
import { writeVerifiedClasses } from './verifiedClassList';
import { fetchOneRosterPages, ONEROSTER_BUDGET_ERROR } from './oneRosterPages';

export const getClassLinkRosterV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: CLASSLINK_FUNCTION_TIMEOUT_SECONDS,
    secrets: [
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'The function must be called while authenticated.'
      );
    }

    const userEmail = request.auth.token.email;
    if (!userEmail) {
      throw new HttpsError(
        'invalid-argument',
        'User must have an email associated with their account.'
      );
    }
    // userEmail drives the ClassLink roster lookup below, so it must be verified (same rail as isAdmin()).
    if (request.auth.token.email_verified !== true) {
      throw new HttpsError(
        'permission-denied',
        'Caller email must be verified.'
      );
    }

    const clientId = CLASSLINK_CLIENT_ID.value();
    const clientSecret = CLASSLINK_CLIENT_SECRET.value();
    const tenantUrl = CLASSLINK_TENANT_URL.value();

    if (!clientId || !clientSecret || !tenantUrl) {
      throw new HttpsError(
        'internal',
        'ClassLink configuration is missing on the server.'
      );
    }

    const cleanTenantUrl = tenantUrl.replace(/\/$/, '');
    const started = Date.now();

    try {
      if (!isSafeEmailForOneRosterFilter(userEmail)) {
        return { classes: [], studentsByClass: {} };
      }
      const usersBaseUrl = `${cleanTenantUrl}${ONEROSTER_BASE}/users`;
      const userParams = { filter: `email='${userEmail}'` };

      const userHeaders = getOAuthHeaders(
        usersBaseUrl,
        userParams,
        'GET',
        clientId,
        clientSecret
      );

      const userResponse = await axios.get<{ users: OneRosterUserWithRole[] }>(
        usersBaseUrl,
        {
          params: userParams,
          headers: { ...userHeaders },
          timeout: CLASSLINK_TIMEOUT_MS,
        }
      );

      // Students share the staff email domain; only a ClassLink staff record lists its classes.
      const teacher = (userResponse.data.users ?? []).find(isOneRosterStaff);
      if (!teacher) {
        return { classes: [], studentsByClass: {} };
      }

      const teacherSourcedId = teacher.sourcedId;

      const creds = {
        classlinkClientId: clientId,
        classlinkClientSecret: clientSecret,
      };
      const classes = await fetchOneRosterPages<ClassLinkClass>(
        `${cleanTenantUrl}${ONEROSTER_BASE}/users/${encodeURIComponent(teacherSourcedId)}/classes`,
        'classes',
        creds,
        false,
        started
      );
      // A cut-off list would add only some classes to the verified list, so fail instead.
      if (!classes) throw new Error('class list truncated');
      // The dialog can import only these classes, so they join the caller's verified list (a full re-read is the refresh job's).
      try {
        await writeVerifiedClasses(admin.firestore(), request.auth.uid, {
          classlink: null,
          test: null,
          addClasslink: classes
            .map((c) => c.sourcedId)
            .filter((id): id is string => typeof id === 'string'),
        });
      } catch (err) {
        console.error(
          '[getClassLinkRosterV1] verified class list write failed:',
          err instanceof Error ? err.message : 'unexpected'
        );
      }
      const studentsByClass: Record<string, ClassLinkStudent[]> = {};

      // Chunk the per-class student lookups so a teacher with 100+ classes
      // doesn't fire 100+ simultaneous HTTP requests at ClassLink. Audit
      // item #5. Batch size 15 is the mid-point of the audit's 10-20 range.
      const CLASSLINK_FANOUT_CHUNK = 15;
      for (const classBatch of chunk(classes, CLASSLINK_FANOUT_CHUNK)) {
        await Promise.all(
          classBatch.map(async (cls: ClassLinkClass) => {
            try {
              const students = await fetchOneRosterPages<ClassLinkStudent>(
                `${cleanTenantUrl}${ONEROSTER_BASE}/classes/${encodeURIComponent(cls.sourcedId)}/students`,
                'users',
                creds,
                true,
                started
              );
              if (!students) throw new Error('student list truncated');
              studentsByClass[cls.sourcedId] = students;
            } catch (err) {
              if (
                err instanceof Error &&
                err.message === ONEROSTER_BUDGET_ERROR
              )
                throw err;
              // Single-class failures aren't fatal (the teacher's other
              // classes should still load), but they must be visible —
              // an empty `[]` here without a log makes ClassLink auth
              // expiry or per-class permission issues silently look like
              // "this class has no students" to the teacher.
              console.warn(
                '[getClassLinkRosterV1] students fetch failed for class',
                {
                  classId: cls.sourcedId,
                  error: err instanceof Error ? err.message : String(err),
                }
              );
              studentsByClass[cls.sourcedId] = [];
            }
          })
        );
      }

      return {
        classes,
        studentsByClass,
      };
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        const axiosError = error as AxiosError;
        throw new HttpsError(
          'internal',
          `Failed to fetch data from ClassLink: ${axiosError.message}`
        );
      }
      throw new HttpsError('internal', 'Failed to fetch data from ClassLink');
    }
  }
);
