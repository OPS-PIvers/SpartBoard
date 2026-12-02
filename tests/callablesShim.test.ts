import { describe, expect, it, vi } from 'vitest';
import type { Page } from '@playwright/test';
import { serveCallables } from './e2e-emulator/helpers/callables';

type Handler = (route: unknown) => Promise<void>;

const call = async (headers: Record<string, string>) => {
  let handler: Handler | undefined;
  const page = {
    route: (_url: string, h: Handler) => {
      handler = h;
      return Promise.resolve();
    },
  } as unknown as Page;
  await serveCallables(page);
  const fulfill = vi.fn(() => Promise.resolve());
  await handler?.({
    request: () => ({
      method: () => 'POST',
      headers: () => headers,
      postDataJSON: () => ({ data: { plcId: 'p', writes: [] } }),
    }),
    fulfill,
  });
  return fulfill.mock.calls[0] as unknown as [
    { status: number; json: { error: { status: string } } },
  ];
};

describe('callable shim', () => {
  it('rejects a signed-out call as unauthenticated', async () => {
    const [res] = await call({});
    expect(res.status).toBe(401);
    expect(res.json.error.status).toBe('UNAUTHENTICATED');
  });

  it('rejects a token with no sub as unauthenticated', async () => {
    const payload = Buffer.from('{}').toString('base64url');
    const [res] = await call({ authorization: `Bearer a.${payload}.c` });
    expect(res.json.error.status).toBe('UNAUTHENTICATED');
  });
});
