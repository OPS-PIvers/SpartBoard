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
import { requireIssuerOrg } from './issuerClassId';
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
      if (!classes) throw new Error('class list truncated');
      try {
        const db = admin.firestore();
        await writeVerifiedClasses(db, request.auth.uid, {
          issuerOrgId: await requireIssuerOrg(db, userEmail),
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
