// The Claude connector's MCP endpoint: stateless Streamable HTTP with JSON responses (plan: "Architecture").
import { onRequest } from 'firebase-functions/v2/https';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import {
  DAILY_CALL_LIMIT_PER_INSTANCE,
  STATUS_CACHE_MS,
  publicOrigin,
  resourceMetadataUrl,
} from './config';
import { verifyAccessToken, type AccessClaims } from './tokens';
import {
  isActiveOrgMemberOrAdmin,
  isConnectorFeatureGranted,
} from './eligibility';
import { grantRef } from './grants';
import { BoundedLruMap } from '../utils/boundedLruMap';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
} from '../secrets';
import { safeErr } from '../safeLog';

type Firestore = admin.firestore.Firestore;
type Response = Parameters<Parameters<typeof onRequest>[0]>[1];

const statusCache = new BoundedLruMap<string, { ok: boolean; at: number }>(
  2000
);
const callCounts = new BoundedLruMap<string, { day: string; count: number }>(
  5000
);

/** Grant still live, caller still active staff or admin and the gate still open; cached per instance so a normal call reads nothing (CC-D16). */
export async function isGrantActive(
  db: Firestore,
  claims: AccessClaims,
  now = Date.now()
): Promise<boolean> {
  const key = `${claims.uid}/${claims.grantId}`;
  const hit = statusCache.get(key);
  if (hit && now - hit.at < STATUS_CACHE_MS) return hit.ok;
  const grant = await grantRef(db, claims.uid, claims.grantId).get();
  const ok =
    grant.exists &&
    grant.get('revokedAt') == null &&
    (await isActiveOrgMemberOrAdmin(db, claims.email)).ok &&
    (await isConnectorFeatureGranted(db, claims.email, claims.uid));
  statusCache.set(key, { ok, at: now });
  return ok;
}

/** A JSON-RPC call of the sketch canvas's own save tool. */
export function isCanvasSave(body: unknown): boolean {
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    return false;
  const b = body as { method?: unknown; params?: { name?: unknown } };
  return b.method === 'tools/call' && b.params?.name === 'save_sketch_canvas';
}

/** In-memory per-instance ceiling on calls per teacher per day (CC-D16). */
export function takeCall(uid: string, now = Date.now()): boolean {
  const day = new Date(now).toISOString().slice(0, 10);
  const entry = callCounts.get(uid);
  const count = entry && entry.day === day ? entry.count : 0;
  if (count >= DAILY_CALL_LIMIT_PER_INSTANCE) return false;
  callCounts.set(uid, { day, count: count + 1 });
  return true;
}

/** The browser-run script's picture upload; the ticket in the body is its only credential. */
async function uploadTourPictures(
  db: Firestore,
  method: string,
  body: unknown,
  res: Response
): Promise<void> {
  if (method !== 'POST') {
    res.status(405).set('Allow', 'POST').json({ error: 'Use POST.' });
    return;
  }
  const { pictureUpload, savePictures } = await import('./tourPictures');
  const { ToolError } = await import('./activity');
  const parsed = pictureUpload.safeParse(body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Send { ticket, pictures: [{ step_id, image, w, h }] }.',
    });
    return;
  }
  try {
    res.json(await savePictures(db, parsed.data));
  } catch (err) {
    if (err instanceof ToolError) {
      res.status(403).json({ error: err.message });
      return;
    }
    console.error('[mcpServer] tour pictures failed', safeErr(err));
    res.status(500).json({ error: 'The pictures could not be saved.' });
  }
}

/** A picture from a Claude chat or the upload page; the ticket in Authorization is its only credential. */
async function uploadChatPicture(
  db: Firestore,
  req: {
    method: string;
    headers: Record<string, string | string[] | undefined>;
    rawBody?: Buffer;
  },
  res: Response
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).set('Allow', 'POST').json({ error: 'Use POST.' });
    return;
  }
  const auth = req.headers.authorization;
  const header = typeof auth === 'string' ? auth : '';
  const ticket = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (ticket.length < 20 || ticket.length > 200) {
    res
      .status(401)
      .json({ error: 'Send the upload ticket as a Bearer token.' });
    return;
  }
  const { savePictureUpload } = await import('./pictureUploads');
  const { ToolError } = await import('./activity');
  const name = req.headers['x-file-name'];
  try {
    const outcome = await savePictureUpload(db, {
      ticket,
      body: req.rawBody,
      fileName: typeof name === 'string' ? name : undefined,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    if (err instanceof ToolError) {
      res.status(403).json({ error: err.message });
      return;
    }
    console.error('[mcpServer] picture upload failed', safeErr(err));
    res.status(500).json({ error: 'The picture could not be saved.' });
  }
}

function unauthorized(res: Response, description: string): void {
  res
    .status(401)
    .set(
      'WWW-Authenticate',
      `Bearer resource_metadata="${resourceMetadataUrl()}", error="invalid_token", error_description="${description}"`
    )
    .json({ error: 'invalid_token', error_description: description });
}

export const mcpServer = onRequest(
  {
    // Flashcards Speak runs the espeak lookup in-process (S10); about 220 MB once loaded.
    memory: '1GiB',
    timeoutSeconds: 60,
    maxInstances: 10,
    concurrency: 40,
    invoker: 'public',
    // Drive-backed tools refresh the teacher's stored Google grant.
    secrets: [
      GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET,
      GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
    ],
  },
  async (req, res) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID, X-File-Name'
    );
    res.set(
      'Access-Control-Expose-Headers',
      'WWW-Authenticate, Mcp-Session-Id'
    );
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }

    const db = admin.firestore();
    if ((req.path ?? '').endsWith('/tour-pictures')) {
      await uploadTourPictures(db, req.method, req.body, res);
      return;
    }
    if ((req.path ?? '').endsWith('/picture-uploads')) {
      await uploadChatPicture(db, req, res);
      return;
    }
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) {
      unauthorized(res, 'Sign in to SpartBoard to continue');
      return;
    }
    const claims = await verifyAccessToken(db, token);
    if (!claims) {
      unauthorized(res, 'Token expired or invalid');
      return;
    }
    if (!(await isGrantActive(db, claims))) {
      unauthorized(res, 'This SpartBoard connection was disconnected');
      return;
    }
    // Stateless server: no SSE stream to open and no session to delete.
    if (req.method !== 'POST') {
      res
        .status(405)
        .set('Allow', 'POST')
        .json({
          jsonrpc: '2.0',
          error: { code: -32000, message: 'Method not allowed.' },
          id: null,
        });
      return;
    }
    // Canvas saves count on their own, so an editing session can't use up the admin's connector calls.
    const bucket = isCanvasSave(req.body) ? `${claims.uid}#canvas` : claims.uid;
    if (!takeCall(bucket)) {
      res.status(429).json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'Daily SpartBoard request limit reached.',
        },
        id: null,
      });
      return;
    }

    // Lazy: keeps the MCP SDK out of every other function's cold start.
    const [
      { McpServer },
      { StreamableHTTPServerTransport },
      { registerTools, hiddenToolsFor, SERVER_INSTRUCTIONS },
      { registerPrompts },
      { slimToolListing },
      { registerAppResources },
    ] = await Promise.all([
      import('@modelcontextprotocol/sdk/server/mcp.js'),
      import('@modelcontextprotocol/sdk/server/streamableHttp.js'),
      import('./tools'),
      import('./prompts'),
      import('./toolKit'),
      import('./apps'),
    ]);
    const server = new McpServer(
      {
        name: 'spartboard',
        title: 'SpartBoard',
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
      { instructions: SERVER_INSTRUCTIONS }
    );
    const ctx = {
      db,
      uid: claims.uid,
      email: claims.email,
      grantId: claims.grantId,
    };
    registerTools(server, ctx);
    registerPrompts(server);
    registerAppResources(server);
    slimToolListing(server, () => hiddenToolsFor(ctx));
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('[mcpServer] request failed', {
        uid: claims.uid,
        err: safeErr(err),
      });
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: 'Internal error' },
          id: null,
        });
      }
    }
  }
);
