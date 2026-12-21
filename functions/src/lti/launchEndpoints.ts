import { onRequest, onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from '../firebaseAdmin';

import {
  getLtiPlatformConfig,
  TOOL_ORIGIN,
  TOOL_LAUNCH_URL,
  MESSAGE_TYPE_DEEP_LINKING,
} from './config';
import { verifyLaunchJwt, launchRedirectTarget } from './jwt';
import type { NrpsEndpoint } from './jwt';
import { ltiStudentUid } from './identity';
import { resolveClasslinkIdentity } from './classlinkBridge';
import {
  persistLtiLaunchContext,
  ltiQuizOwner,
  resolveLtiTargetSession,
} from './nrpsStore';
import type { LtiTargetSessionArgs } from './nrpsStore';
import { chooseLaunchUid } from './preLinkResponse';
import {
  putOidcState,
  consumeOidcStateRecord,
  mintLaunchCode,
  consumeLaunchCode,
  newOpaqueId,
} from './stores';
import type { StoredLaunch } from './stores';
import { isDistrictTeacher } from './teacherAuth';
import {
  ALLOWED_ORIGINS,
  normalizeEmailDomain,
  resolveOrgIdForDomain,
} from '../classlinkShared';
import { assertViewAsAllowed } from '../viewAsGuard';
import {
  addVerifiedLmsClasses,
  staffEmailFromToken,
} from '../verifiedClassList';
import { studentFirstName } from '../studentFirstName';
import {
  bindingIdFor,
  hashBindingId,
  bindingCookieHeader,
  checkBinding,
  browserFamily,
  restartLoginPath,
  restartPageHtml,
} from './browserBinding';
import type { LoginRestartParams } from './browserBinding';
import { safeErr } from '../safeLog';
import { expandTokenClassIds } from '../studentTokenClassIds';

const STUDENT_PSEUDONYM_HMAC_SECRET = defineSecret(
  'STUDENT_PSEUDONYM_HMAC_SECRET'
);

const CLASSLINK_CLIENT_ID = defineSecret('CLASSLINK_CLIENT_ID');
const CLASSLINK_CLIENT_SECRET = defineSecret('CLASSLINK_CLIENT_SECRET');
const CLASSLINK_TENANT_URL = defineSecret('CLASSLINK_TENANT_URL');

function stringParams(...sources: unknown[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const src of sources) {
    if (!src || typeof src !== 'object' || Buffer.isBuffer(src)) continue;
    for (const [k, v] of Object.entries(src)) {
      if (typeof v === 'string') out[k] = v;
      else if (Array.isArray(v) && typeof v[0] === 'string') out[k] = v[0];
    }
  }
  return out;
}

function mergedParams(req: {
  query?: unknown;
  body?: unknown;
}): Record<string, string> {
  return stringParams(req.query, req.body);
}

function formPostParams(req: {
  method?: string;
  body?: unknown;
}): Record<string, string> | null {
  if (req.method !== 'POST') return null;
  return stringParams(req.body);
}

export const ltiLogin = onRequest(
  { region: 'us-central1', memory: '256MiB' },
  async (req, res) => {
    try {
      const db = admin.firestore();
      const cfg = await getLtiPlatformConfig(db);
      const p = mergedParams(req);

      console.log('[ltiLogin] inbound', {
        iss: p.iss,
        client_id: p.client_id,
        target_link_uri: p.target_link_uri,
        lti_message_hint: p.lti_message_hint,
        lti_deployment_id: p.lti_deployment_id,
        lti_storage_target: p.lti_storage_target,
        hasLoginHint: !!p.login_hint,
      });

      if (p.iss && p.iss !== cfg.issuer) {
        res.status(400).send('Invalid issuer');
        return;
      }
      if (p.client_id && p.client_id !== cfg.clientId) {
        res.status(400).send('Invalid client_id');
        return;
      }
      if (!p.login_hint) {
        res.status(400).send('Missing login_hint');
        return;
      }

      const state = newOpaqueId(32);
      const nonce = newOpaqueId(32);
      const bindingId = bindingIdFor(req.get('cookie'));
      const loginParams: LoginRestartParams = {
        iss: p.iss ?? null,
        login_hint: p.login_hint,
        target_link_uri: p.target_link_uri ?? null,
        lti_message_hint: p.lti_message_hint ?? null,
        client_id: p.client_id ?? null,
        lti_deployment_id: p.lti_deployment_id ?? null,
      };
      await putOidcState(db, state, nonce, {
        bindingHash: hashBindingId(bindingId),
        loginParams: { ...loginParams },
        topLevel: p.top === '1',
      });

      const authUrl = new URL(cfg.authorizeUrl);
      const q = authUrl.searchParams;
      q.set('scope', 'openid');
      q.set('response_type', 'id_token');
      q.set('response_mode', 'form_post');
      q.set('client_id', cfg.clientId);
      q.set('redirect_uri', TOOL_LAUNCH_URL);
      q.set('login_hint', p.login_hint);
      q.set('state', state);
      q.set('nonce', nonce);
      q.set('prompt', 'none');
      if (p.lti_message_hint) q.set('lti_message_hint', p.lti_message_hint);

      res.set('Cache-Control', 'no-store');
      res.append('Set-Cookie', bindingCookieHeader(bindingId));
      res.redirect(302, authUrl.toString());
    } catch (err) {
      console.error('[ltiLogin] error', safeErr(err));
      res.status(500).send('LTI login initiation failed.');
    }
  }
);

export const ltiLaunch = onRequest(
  { region: 'us-central1', memory: '256MiB' },
  async (req, res) => {
    try {
      const p = formPostParams(req);
      if (!p) {
        console.warn('[ltiLaunch] refused a launch that was not a form post', {
          method: req.method,
        });
        res.set('Cache-Control', 'no-store');
        res.set('Allow', 'POST');
        res.status(405).send('Launch must be a form post.');
        return;
      }
      const db = admin.firestore();
      const cfg = await getLtiPlatformConfig(db);
      const idToken = p.id_token ?? '';
      const state = p.state ?? '';

      console.log('[ltiLaunch] inbound', {
        hasIdToken: !!idToken,
        hasState: !!state,
        contentType: req.get('content-type'),
      });

      if (!idToken || !state) {
        res.status(400).send('Missing id_token or state.');
        return;
      }

      const stateRecord = await consumeOidcStateRecord(db, state);
      if (!stateRecord) {
        res.status(400).send('Invalid or expired launch state.');
        return;
      }
      const nonce = stateRecord.nonce;
      res.set('Cache-Control', 'no-store');

      let claims;
      try {
        claims = await verifyLaunchJwt(idToken, {
          clientId: cfg.clientId,
          expectedDeploymentId: cfg.deploymentId,
          issuer: cfg.issuer,
        });
      } catch (e) {
        console.error('[ltiLaunch] id_token validation failed', safeErr(e));
        res.status(401).send('Launch validation failed.');
        return;
      }

      if (claims.nonce !== nonce) {
        console.error('[ltiLaunch] nonce mismatch');
        res.status(401).send('Launch validation failed (nonce).');
        return;
      }

      const binding = checkBinding(stateRecord.bindingHash, req.get('cookie'));
      console.log('[ltiLaunch] browser binding', {
        binding,
        mode: cfg.launchBinding,
        topLevel: stateRecord.topLevel,
        role: claims.role,
        messageType: claims.messageType,
        browser: browserFamily(req.get('user-agent')),
      });
      if (
        cfg.launchBinding === 'enforce' &&
        (binding === 'missing' || binding === 'mismatch')
      ) {
        const loginHint = stateRecord.loginParams?.['login_hint'];
        if (stateRecord.topLevel || typeof loginHint !== 'string') {
          res.status(401).send('Launch validation failed.');
          return;
        }
        const lp = stateRecord.loginParams ?? {};
        const str = (k: string): string | null =>
          typeof lp[k] === 'string' ? lp[k] : null;
        res
          .status(200)
          .type('html')
          .send(
            restartPageHtml(
              restartLoginPath({
                iss: str('iss'),
                login_hint: loginHint,
                target_link_uri: str('target_link_uri'),
                lti_message_hint: str('lti_message_hint'),
                client_id: str('client_id'),
                lti_deployment_id: str('lti_deployment_id'),
              })
            )
          );
        return;
      }

      console.log('[ltiLaunch] validated', {
        role: claims.role,
        messageType: claims.messageType,
        contextId: claims.contextId,
        deploymentId: claims.deploymentId,
        hasAgs: !!claims.ags,
        hasNrps: !!claims.nrps,
        hasDeepLinking: !!claims.deepLinking,
        hasName: !!claims.name,
        hasEmail: !!claims.email,
      });

      const code = await mintLaunchCode(db, {
        role: claims.role,
        messageType: claims.messageType,
        sub: claims.sub,
        deploymentId: claims.deploymentId,
        contextId: claims.contextId,
        contextTitle: claims.contextTitle,
        resourceLinkId: claims.resourceLinkId,
        ags: claims.ags,
        nrps: claims.nrps,
        deepLinking: claims.deepLinking,
        custom: claims.custom,
        email: claims.email,
        name: claims.name,
        bindingHash: binding === 'ok' ? stateRecord.bindingHash : null,
      });

      const target = launchRedirectTarget(claims.role, claims.isDeepLinking);
      const url = new URL(TOOL_ORIGIN + target.path);
      url.searchParams.set('lc', code);
      if (target.deeplink) {
        url.searchParams.set('mode', 'deeplink');
      } else if (claims.role === 'student' && claims.custom) {
        const custom = claims.custom;
        const kind =
          typeof custom['kind'] === 'string' ? custom['kind'] : 'quiz';
        url.searchParams.set('kind', kind);
        if (kind === 'va' && typeof custom['session_id'] === 'string') {
          const signer = launchTeacherUid(custom);
          if (
            signer &&
            !(await resolveLtiTargetSession(db, {
              kind: 'va',
              sessionId: custom['session_id'],
              teacherUid: signer,
            }))
          ) {
            res
              .status(409)
              .send(
                'This assignment link needs to be added again by your teacher.'
              );
            return;
          }
          url.searchParams.set('sessionId', custom['session_id']);
        } else if (typeof custom['quiz_code'] === 'string') {
          url.searchParams.set('code', custom['quiz_code']);
          const teacher = await ltiQuizOwner(
            db,
            custom['quiz_code'],
            launchTeacherUid(custom),
            claims.contextId
          );
          if (!teacher) {
            res
              .status(409)
              .send(
                'This assignment link needs to be added again by your teacher.'
              );
            return;
          }
          url.searchParams.set('teacher', teacher);
        }
      }

      res.redirect(302, url.toString());
    } catch (err) {
      console.error('[ltiLaunch] error', safeErr(err));
      res.status(500).send('LTI launch failed.');
    }
  }
);

function launchTargetSession(
  custom: Record<string, unknown> | null | undefined,
  contextId: string | null
): LtiTargetSessionArgs | null {
  if (custom?.['kind'] === 'va') {
    const sessionId = custom['session_id'];
    return typeof sessionId === 'string' && sessionId
      ? { kind: 'va', sessionId, teacherUid: launchTeacherUid(custom) }
      : null;
  }
  const quizCode = custom?.['quiz_code'];
  return typeof quizCode === 'string' && quizCode
    ? {
        kind: 'quiz',
        quizCode,
        teacherUid: launchTeacherUid(custom),
        contextId,
      }
    : null;
}

function launchTeacherUid(
  custom: Record<string, unknown> | null | undefined
): string | null {
  const uid = custom?.['teacher_uid'];
  return typeof uid === 'string' && uid ? uid : null;
}

async function recordTeacherSection(
  db: admin.firestore.Firestore,
  auth: { uid: string; token: unknown } | undefined,
  launch: {
    role: string;
    messageType?: string;
    contextId?: string | null;
    email?: string | null;
  }
): Promise<void> {
  if (
    launch.role !== 'teacher' ||
    launch.messageType !== MESSAGE_TYPE_DEEP_LINKING ||
    !launch.contextId
  )
    return;
  const email = auth ? staffEmailFromToken(auth.token) : null;
  const launchEmail = (launch.email ?? '').trim().toLowerCase();
  const skip = !auth
    ? 'signed-out'
    : !email
      ? 'not-staff'
      : !launchEmail
        ? 'no-launch-email'
        : email !== launchEmail
          ? 'email-mismatch'
          : null;
  if (skip || !auth) {
    console.warn('[ltiExchange] teacher section not recorded:', skip);
    return;
  }
  try {
    await addVerifiedLmsClasses(db, auth.uid, [
      `schoology:${launch.contextId}`,
    ]);
  } catch (err) {
    console.error(
      '[ltiExchange] verified class list write failed:',
      err instanceof Error ? err.message : 'unexpected'
    );
  }
}

export function launchBindingAllows(
  launch: StoredLaunch,
  districtTeacherEmail: string | null,
  cookieHeader: string | undefined
): boolean {
  if (!launch.bindingHash) return true;
  if (checkBinding(launch.bindingHash, cookieHeader) === 'ok') return true;
  if (
    launch.role !== 'teacher' ||
    launch.messageType !== MESSAGE_TYPE_DEEP_LINKING
  )
    return false;
  if (!districtTeacherEmail) return false;
  const launchEmail = (launch.email ?? '').trim().toLowerCase();
  return !launchEmail || launchEmail === districtTeacherEmail;
}

export const ltiExchange = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: [
      STUDENT_PSEUDONYM_HMAC_SECRET,
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
  },
  async (request) => {
    await assertViewAsAllowed(request);
    const data = (request.data ?? {}) as { code?: unknown };
    const code = typeof data.code === 'string' ? data.code : '';
    if (!code) {
      throw new HttpsError('invalid-argument', 'Missing launch code.');
    }

    const db = admin.firestore();
    const callerEmail = request.auth
      ? staffEmailFromToken(request.auth.token)
      : null;
    const districtTeacherEmail =
      callerEmail &&
      request.auth &&
      (await isDistrictTeacher(request.auth.token))
        ? callerEmail
        : null;
    const launch = await consumeLaunchCode(db, code, (l) =>
      launchBindingAllows(
        l,
        districtTeacherEmail,
        request.rawRequest?.headers?.cookie
      )
    );
    if (launch === 'refused') {
      console.warn(
        '[ltiExchange] launch code presented without its browser binding'
      );
      throw new HttpsError('permission-denied', 'Launch validation failed.');
    }
    if (!launch) {
      throw new HttpsError(
        'unauthenticated',
        'Launch code is invalid or expired.'
      );
    }

    const context = {
      role: launch.role,
      messageType: launch.messageType,
      isDeepLinking: launch.messageType === MESSAGE_TYPE_DEEP_LINKING,
      contextId: launch.contextId,
      contextTitle: launch.contextTitle,
      resourceLinkId: launch.resourceLinkId,
      deploymentId: launch.deploymentId,
      name: launch.name,
      email: launch.email,
      deepLinking: launch.deepLinking ?? null,
      custom: launch.custom ?? null,
    };

    if (launch.role !== 'student') {
      await recordTeacherSection(db, request.auth, launch);
      return { ...context, studentRole: false };
    }

    const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!hmacSecret) {
      throw new HttpsError('internal', 'Server not configured.');
    }
    const subUid = ltiStudentUid(launch.sub, hmacSecret);

    let orgId: string | null = null;
    if (launch.email) {
      const domain = normalizeEmailDomain(launch.email);
      if (domain) orgId = await resolveOrgIdForDomain(db, domain);
    }
    const sectionClassIds = launch.contextId
      ? [`schoology:${launch.contextId}`]
      : [];

    const bridged = await resolveClasslinkIdentity(db, {
      contextId: launch.contextId,
      email: launch.email,
      subUid,
      hmacSecret,
      classlink: {
        tenantUrl: CLASSLINK_TENANT_URL.value(),
        clientId: CLASSLINK_CLIENT_ID.value(),
        clientSecret: CLASSLINK_CLIENT_SECRET.value(),
      },
    });
    const uid = bridged
      ? await chooseLaunchUid(db, {
          subUid,
          bridgedUid: bridged.uid,
          target: launchTargetSession(launch.custom, launch.contextId),
        })
      : subUid;
    const classIds = bridged
      ? [bridged.classlinkClassId, ...sectionClassIds]
      : sectionClassIds;

    let customToken: string;
    try {
      const orgClaim = orgId ? { orgId } : {};
      const firstName = studentFirstName(undefined, launch.name);
      customToken = await admin.auth().createCustomToken(uid, {
        studentRole: true,
        ...orgClaim,
        classIds: expandTokenClassIds(orgId, classIds, {
          studentRole: true,
          ...orgClaim,
          firstName,
        }),
        firstName,
      });
    } catch (err) {
      console.error('[ltiExchange] createCustomToken failed', safeErr(err));
      throw new HttpsError('internal', 'Failed to mint auth token.');
    }

    if (launch.resourceLinkId && launch.ags) {
      try {
        const gradeLinkRef = db.doc(
          `lti_grade_links/${uid}/resources/${launch.resourceLinkId}`
        );
        const existingGradeLink = await gradeLinkRef.get();
        const gradeLinkData = existingGradeLink.data();
        const storedContextId: string | null =
          gradeLinkData && typeof gradeLinkData.contextId === 'string'
            ? gradeLinkData.contextId
            : null;
        const target = launchTargetSession(launch.custom, launch.contextId);
        const owner =
          typeof gradeLinkData?.teacherUid === 'string' || !target
            ? null
            : ((await resolveLtiTargetSession(db, target))?.sessionData
                .teacherUid as unknown);
        await gradeLinkRef.set(
          {
            ...(typeof owner === 'string' && owner
              ? { teacherUid: owner }
              : {}),
            sub: launch.sub,
            contextId: launch.contextId ?? storedContextId,
            resourceLinkId: launch.resourceLinkId,
            ags: launch.ags,
            updatedAt: Date.now(),
          },
          { merge: true }
        );
      } catch (err) {
        console.warn(
          '[ltiExchange] grade-link persist failed (non-fatal)',
          safeErr(err)
        );
      }
    }

    const membershipUrl =
      (launch.nrps as NrpsEndpoint | null)?.contextMembershipsUrl ?? null;
    const contextId = launch.contextId;
    if (contextId) {
      const common = {
        contextId,
        contextTitle: launch.contextTitle,
        resourceLinkId: launch.resourceLinkId,
        membershipUrl,
        deploymentId: launch.deploymentId,
        bridgedClassId: bridged?.classlinkClassId ?? null,
      };
      try {
        if (launch.custom?.['kind'] === 'va') {
          const sessionId =
            typeof launch.custom?.['session_id'] === 'string'
              ? launch.custom['session_id']
              : '';
          await persistLtiLaunchContext(db, {
            kind: 'va',
            sessionId,
            teacherUid: launchTeacherUid(launch.custom),
            ...common,
          });
        } else {
          const quizCode =
            typeof launch.custom?.['quiz_code'] === 'string'
              ? launch.custom['quiz_code']
              : '';
          await persistLtiLaunchContext(db, {
            kind: 'quiz',
            quizCode,
            teacherUid: launchTeacherUid(launch.custom),
            ...common,
          });
        }
      } catch (err) {
        console.warn(
          '[ltiExchange] LTI launch-context persist failed (non-fatal)',
          safeErr(err)
        );
      }
    }

    return { ...context, studentRole: true, customToken };
  }
);
