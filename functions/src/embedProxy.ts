import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import axios from 'axios';
import net from 'net';
import { ALLOWED_ORIGINS } from './classlinkShared';
import './functionsInit';
import { assertViewAsAllowed } from './viewAsGuard';
import { assertAiTeacherCaller } from './aiCallerGate';
import {
  createPinnedAgent,
  isBlockedIp,
  resolveAndValidateHost,
  type ResolvedAddress,
} from './ssrfGuard';
import { safeErr } from './safeLog';

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

export const fetchExternalProxy = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const data = request.data as { url: string };
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'The function must be called while authenticated.'
      );
    }
    await assertAiTeacherCaller(admin.firestore(), request.auth.token);

    try {
      const parsedUrl = new URL(data.url);
      if (
        parsedUrl.protocol !== 'https:' ||
        (parsedUrl.hostname !== 'api.openweathermap.org' &&
          parsedUrl.hostname !== 'owc.enterprise.earthnetworks.com' &&
          parsedUrl.hostname !== 'orono.api.nutrislice.com')
      ) {
        throw new Error('Invalid host or protocol');
      }
    } catch {
      throw new HttpsError(
        'invalid-argument',
        'Invalid proxy URL. Only https://api.openweathermap.org, https://owc.enterprise.earthnetworks.com, and https://orono.api.nutrislice.com are allowed.'
      );
    }

    const MAX_RESPONSE_BYTES = 1_048_576;

    try {
      const response = await axios.get<unknown>(data.url, {
        maxContentLength: MAX_RESPONSE_BYTES,
        maxBodyLength: MAX_RESPONSE_BYTES,
        maxRedirects: 0,
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'application/json, text/plain, */*',
        },
      });
      return response.data;
    } catch (error: unknown) {
      console.error('External Proxy Error:', safeErr(error));
      if (
        axios.isAxiosError(error) &&
        /maxContentLength|maxBodyLength/i.test(error.message ?? '')
      ) {
        throw new HttpsError(
          'resource-exhausted',
          `Upstream response exceeded the ${MAX_RESPONSE_BYTES / 1024} KB proxy limit.`
        );
      }
      const msg =
        error instanceof Error ? error.message : 'External fetch failed';
      throw new HttpsError('internal', msg);
    }
  }
);

export const checkUrlCompatibility = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 20,
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const data = request.data as { url: string };
    if (!request.auth) {
      throw new HttpsError(
        'unauthenticated',
        'The function must be called while authenticated.'
      );
    }
    await assertAiTeacherCaller(admin.firestore(), request.auth.token);

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(data.url);
    } catch {
      throw new HttpsError('invalid-argument', 'Invalid URL provided.');
    }

    if (parsedUrl.protocol !== 'https:') {
      throw new HttpsError('invalid-argument', 'Only HTTPS URLs are allowed.');
    }

    const hostname = parsedUrl.hostname.toLowerCase();
    const blockedPatterns = [
      /^localhost$/,
      /^127\./,
      /^10\./,
      /^172\.(1[6-9]|2[0-9]|3[01])\./,
      /^192\.168\./,
      /^169\.254\./,
      /^0\./,
      /^metadata\./,
      /metadata\.google\.internal/,
      /^\[::/,
      /^\[f[cd]/,
      /^\[fe[89a-f]/,
    ];
    const literalIp = hostname.replace(/^\[|\]$/g, '');
    if (
      blockedPatterns.some((pattern) => pattern.test(hostname)) ||
      (net.isIP(literalIp) !== 0 && isBlockedIp(literalIp))
    ) {
      throw new HttpsError(
        'invalid-argument',
        'URLs pointing to private or reserved IP ranges are not allowed.'
      );
    }

    let addresses: ResolvedAddress[];
    try {
      addresses = await resolveAndValidateHost(literalIp);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : '';
      if (
        message === 'Blocked host' ||
        message === 'Host resolves to a private address'
      ) {
        throw new HttpsError(
          'invalid-argument',
          'URLs pointing to private or reserved IP ranges are not allowed.'
        );
      }
      console.error('Compatibility Check DNS Error:', safeErr(error));
      return {
        isEmbeddable: false,
        error: message || 'Failed to check site',
        uncertain: true,
      };
    }

    try {
      const response = await axios.head(data.url, {
        httpsAgent: createPinnedAgent(addresses),
        timeout: 10000,
        maxRedirects: 0,
        headers: { 'User-Agent': BROWSER_USER_AGENT },
      });

      const xFrameOptions = (
        (response.headers['x-frame-options'] as string) || ''
      ).toLowerCase();
      const csp = (
        (response.headers['content-security-policy'] as string) || ''
      ).toLowerCase();

      let isEmbeddable = true;
      let reason = '';

      if (xFrameOptions === 'deny' || xFrameOptions === 'sameorigin') {
        isEmbeddable = false;
        reason = `Site specifies 'X-Frame-Options: ${xFrameOptions.toUpperCase()}'.`;
      } else if (csp.includes('frame-ancestors')) {
        if (csp.includes("'self'") || csp.includes("'none'")) {
          isEmbeddable = false;
          reason =
            'Site has a strict Content Security Policy (frame-ancestors).';
        }
      }

      return {
        isEmbeddable,
        reason,
        headers: {
          'x-frame-options': xFrameOptions,
          'content-security-policy': csp,
        },
      };
    } catch (error: unknown) {
      console.error('Compatibility Check Error:', safeErr(error));
      return {
        isEmbeddable: false,
        error: error instanceof Error ? error.message : 'Failed to check site',
        uncertain: true,
      };
    }
  }
);
