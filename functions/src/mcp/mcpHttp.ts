import {
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  createMcpHandler,
  isLegacyRequest,
} from '@modelcontextprotocol/server';
import type { ToolContext } from './activity';
import { registerAppResources } from './apps';
import { publicOrigin } from './config';
import { registerPrompts } from './prompts';
import { safeErr } from '../safeLog';
import { slimToolListing } from './toolKit';
import { SERVER_INSTRUCTIONS, hiddenToolsFor, registerTools } from './tools';

export interface NodeRequestLike {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface NodeResponseLike {
  statusCode: number;
  on(event: 'close', listener: () => void): unknown;
  setHeader(name: string, value: string): unknown;
  end(body: Buffer): unknown;
}

const NEVER_CHANGES = { listChanged: false } as const;

export function buildMcpServer(ctx: ToolContext): McpServer {
  const server = new McpServer(
    {
      name: 'spartboard',
      title: 'Spartboard',
      version: '1.0.0',
      websiteUrl: publicOrigin(),
      icons: [
        {
          src: `${publicOrigin()}/icon-128.png`,
          mimeType: 'image/png',
          sizes: ['128x128'],
        },
      ],
    },
    {
      instructions: SERVER_INSTRUCTIONS,
      capabilities: {
        tools: NEVER_CHANGES,
        prompts: NEVER_CHANGES,
        resources: NEVER_CHANGES,
      },
    }
  );
  registerTools(server, ctx);
  registerPrompts(server);
  registerAppResources(server);
  slimToolListing(server, () => hiddenToolsFor(ctx));
  return server;
}

function toWebRequest(req: NodeRequestLike, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    for (const one of [value ?? []].flat()) headers.append(name, one);
  }
  return new Request(new URL(req.url, publicOrigin()), {
    method: req.method,
    headers,
    signal,
  });
}

async function serveHandshakeClient(
  ctx: ToolContext,
  request: Request,
  parsedBody: unknown
): Promise<Response> {
  const server = buildMcpServer(ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  request.signal.addEventListener('abort', () => void server.close());
  await server.connect(transport);
  return transport.handleRequest(request, { parsedBody });
}

function servePerRequestClient(
  ctx: ToolContext,
  request: Request,
  parsedBody: unknown
): Promise<Response> {
  const handler = createMcpHandler(() => buildMcpServer(ctx), {
    legacy: 'reject',
    maxSubscriptions: 0,
    onerror: (err) =>
      console.warn('[mcpServer] request refused', { err: safeErr(err) }),
  });
  return handler.fetch(request, { parsedBody });
}

export async function serveMcp(
  ctx: ToolContext,
  req: NodeRequestLike,
  res: NodeResponseLike
): Promise<void> {
  const closed = new AbortController();
  res.on('close', () => closed.abort());
  const request = toWebRequest(req, closed.signal);
  const serve = (await isLegacyRequest(request, req.body))
    ? serveHandshakeClient
    : servePerRequestClient;
  const answer = await serve(ctx, request, req.body);
  const body = Buffer.from(await answer.arrayBuffer());
  res.statusCode = answer.status;
  answer.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(body);
}
