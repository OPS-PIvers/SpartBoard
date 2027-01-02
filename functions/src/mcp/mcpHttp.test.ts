import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeStubFirestore } from '../testing/stubFirestore';
import type { ToolContext } from './activity';
import { serveMcp } from './mcpHttp';

const ctx = {
  db: makeStubFirestore({}).db,
  uid: 'u',
  email: 'teacher@example.org',
  grantId: 'g',
} as unknown as ToolContext;

const realFetch = globalThis.fetch;
let http: Server;
let url: URL;

beforeAll(async () => {
  http = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString();
      void serveMcp(
        ctx,
        {
          method: req.method ?? '',
          url: req.url ?? '/',
          headers: req.headers,
          body: text ? JSON.parse(text) : undefined,
        },
        res
      );
    });
  });
  await new Promise<void>((done) => http.listen(0, '127.0.0.1', done));
  url = new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`);
});

afterAll(() => {
  http.closeAllConnections();
  http.close();
});

const post = async (body: unknown, headers: Record<string, string> = {}) => {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    type: res.headers.get('content-type'),
    body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
  };
};

const rpc = (method: string, params: Record<string, unknown> = {}) => ({
  jsonrpc: '2.0',
  id: 1,
  method,
  params,
});

describe.each([
  { era: 'legacy', mode: 'legacy' },
  { era: 'modern', mode: { pin: '2026-07-28' } },
] as const)('a $era client', ({ era, mode }) => {
  it('connects, lists tools and prompts, calls a tool and reads the card', async () => {
    const client = new Client(
      { name: 'c', version: '1' },
      { versionNegotiation: { mode } }
    );
    await client.connect(new StreamableHTTPClientTransport(url));
    expect(client.getProtocolEra()).toBe(era);
    expect(client.getServerVersion()?.name).toBe('spartboard');
    expect(client.getInstructions()).toContain('Spartboard');

    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain('create_quiz');
    expect(names).not.toContain('create_live_tour');
    expect(tools.some((t) => '$schema' in t.inputSchema)).toBe(false);

    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toContain('quiz_from_reading');

    const called = await client.callTool({
      name: 'get_mini_app_spec',
      arguments: {},
    });
    expect(called.isError).toBeFalsy();

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      (input: string | URL | Request, init?: RequestInit) =>
        String(input instanceof Request ? input.url : input).startsWith(
          url.origin
        )
          ? realFetch(input, init)
          : Promise.reject(new Error('offline'))
    );
    const { contents } = await client.readResource({
      uri: 'ui://spartboard/preview-v3',
    });
    expect(contents[0].mimeType).toBe('text/html;profile=mcp-app');
    vi.unstubAllGlobals();
    await client.close();
  });
});

describe('answers on the wire', () => {
  it('sends one JSON body, never a stream', async () => {
    const res = await post(rpc('ping'));
    expect(res).toEqual({
      status: 200,
      type: 'application/json',
      body: { jsonrpc: '2.0', id: 1, result: {} },
    });
  });

  it('accepts the initialized notification with no body', async () => {
    const res = await post({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(res.status).toBe(202);
    expect(res.body).toBeNull();
  });

  it('answers a bad argument as a tool error Claude can correct', async () => {
    const res = await post(
      rpc('tools/call', { name: 'get_quiz', arguments: { quiz_id: 5 } })
    );
    const result = res.body?.result as {
      isError: boolean;
      content: { text: string }[];
    };
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('quiz_id');
  });

  it('accepts a request body over the 4 MB default of the library', async () => {
    const res = await post(
      rpc('tools/call', {
        name: 'get_quiz',
        arguments: { quiz_id: 5, padding: 'x'.repeat(5 * 1024 * 1024) },
      })
    );
    expect(res.status).toBe(200);
  });

  it('refuses a change subscription instead of holding the request open', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const res = await post(
      rpc('subscriptions/listen', {
        notifications: { toolsListChanged: true },
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      }),
      {
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'subscriptions/listen',
      }
    );
    expect(res.body?.error).toMatchObject({ code: -32603 });
  });
});
