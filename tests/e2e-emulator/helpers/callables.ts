import type { Page } from '@playwright/test';
import { plcContentWriteV1 } from '@/functions/src/plcContentWrites';

const CALLABLES = { plcContentWriteV1 } as const;

const ORIGIN = 'https://us-central1-demo-spartboard-e2e.cloudfunctions.net';

interface HttpsWireError {
  httpErrorCode: { status: number };
  toJSON: () => unknown;
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
};

const claimsOf = (
  header: string | undefined
): Record<string, unknown> | null => {
  const payload = header?.replace(/^Bearer /, '').split('.')[1];
  if (!payload) return null;
  const claims = JSON.parse(
    Buffer.from(payload, 'base64url').toString()
  ) as Record<string, unknown>;
  return typeof claims.sub === 'string' && claims.sub ? claims : null;
};

export const serveCallables = async (page: Page): Promise<void> => {
  for (const [name, fn] of Object.entries(CALLABLES)) {
    await page.route(`${ORIGIN}/${name}`, async (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: CORS });
        return;
      }
      try {
        const token = claimsOf(req.headers()['authorization']);
        const body = req.postDataJSON() as { data: unknown };
        const result = await fn.run({
          data: body.data as Parameters<typeof fn.run>[0]['data'],
          auth: token
            ? { uid: String(token.sub), token: token as never, rawToken: '' }
            : undefined,
          rawRequest: {} as never,
          acceptsStreaming: false,
        });
        await route.fulfill({ headers: CORS, json: { result } });
      } catch (err) {
        const e = err as Partial<HttpsWireError>;
        const wire =
          typeof e.toJSON === 'function' && e.httpErrorCode
            ? { status: e.httpErrorCode.status, error: e.toJSON() }
            : {
                status: 500,
                error: { status: 'INTERNAL', message: String(err) },
              };
        await route.fulfill({
          status: wire.status,
          headers: CORS,
          json: { error: wire.error },
        });
      }
    });
  }
};

export const stubCallable = async (
  page: Page,
  name: string,
  result: unknown
): Promise<void> => {
  await page.route(`${ORIGIN}/${name}`, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    await route.fulfill({ headers: CORS, json: { result } });
  });
};
