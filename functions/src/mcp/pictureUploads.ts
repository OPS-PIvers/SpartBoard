// Pictures a teacher shares with Claude: a 30-minute ticket, raw-body POSTs into the teacher's Drive, then `picture:` refs.
import {
  Timestamp,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import { createHash, randomBytes } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { publicOrigin } from './config';
import { ToolError, type ToolContext } from './activity';
import { grantRef } from './grants';
import { isDeactivatedOperatorMember } from './eligibility';
import {
  assetFolder,
  claudePictureFolder,
  copyPictureShared,
  driveTokenFor,
  readDriveBytes,
  trashDriveFile,
  tryTrashDriveFile,
  uploadPrivateImage,
} from './drive';
import { mapWithConcurrency } from '../utils/mapWithConcurrency';
import { READ_ONLY, CREATES, run } from './toolKit';
import { sniffImageType } from '../fetchImportImage';

export const PICTURE_UPLOAD_TICKETS = 'mcp_picture_upload_tickets';
/** Admin SDK only (rules default deny): users/{uid}/claude_pictures/{id}. */
export const PICTURES = 'claude_pictures';
const picturesOf = (db: Firestore, uid: string) =>
  db.collection('users').doc(uid).collection(PICTURES);
export const UPLOAD_TICKET_MS = 30 * 60 * 1000;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
/** Uploads one ticket allows, so a leaked ticket can't fill a Drive. */
export const MAX_UPLOADS_PER_TICKET = 30;
const LIST_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Pictures older than this are trashed from Drive by the daily sweep or the teacher's next upload. */
export const PICTURE_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
/** TTL backstop for picture docs of teachers who never upload again. */
export const PICTURE_DOC_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PRUNE_LIMIT = 20;
const PRUNE_CONCURRENCY = 4;
/** Failed trash attempts after which a picture is left for the doc TTL. */
export const PRUNE_MAX_FAILURES = 3;
const PRUNE_PAGES = 5;
const SWEEP_PAGE = 200;
/** Pictures one sweep tries to trash. */
export const SWEEP_MAX_DOCS = 2000;
/** Docs one sweep reads, given-up ones included. */
const SWEEP_MAX_READS = 20000;
/** Longest a new ticket waits on the prune; the rest is picked up next time. */
export const PRUNE_WAIT_MS = 5000;
const LIST_LIMIT = 20;
const SHOW_LIMIT = 6;
const SHOW_MAX_BYTES = 1_500_000;
const SHOW_TOTAL_BYTES = 4_000_000;
export const PICTURE_REF = /^picture:([A-Za-z0-9_-]{16})$/;
const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

const hashOf = (ticket: string) =>
  createHash('sha256').update(ticket).digest('hex');

export interface PictureDoc {
  uid: string;
  driveId: string;
  mimeType: string;
  name: string;
  bytes: number;
  createdAt: number;
  pruneFailures?: number;
}

export const isPictureRef = (value: string): boolean => PICTURE_REF.test(value);

/** The direct functions URL, since cloud sandboxes often refuse the hosting rewrite on *.web.app. */
export const pictureUploadUrl = (): string => {
  const project = process.env.GCLOUD_PROJECT;
  if (!project || process.env.MCP_PUBLIC_ORIGIN) return hostingUploadUrl();
  return `https://us-central1-${project}.cloudfunctions.net/mcpServer/picture-uploads`;
};
export const hostingUploadUrl = (): string =>
  `${publicOrigin()}/mcp/picture-uploads`;

/** A ticket, good for 30 minutes, for posting pictures into this teacher's Drive. */
export async function issueUploadTicket(ctx: ToolContext, now = Date.now()) {
  // Fails early with the reconnect message when SpartBoard can't reach their Drive.
  const token = await driveTokenFor(ctx.uid);
  await Promise.race([
    pruneOldPictures(ctx, token, now),
    new Promise<void>((resolve) => setTimeout(resolve, PRUNE_WAIT_MS).unref()),
  ]);
  const ticket = randomBytes(32).toString('base64url');
  const expiresAt = now + UPLOAD_TICKET_MS;
  await ctx.db
    .collection(PICTURE_UPLOAD_TICKETS)
    .doc(hashOf(ticket))
    .set({
      uid: ctx.uid,
      email: ctx.email,
      grantId: ctx.grantId,
      expiresAt,
      // TTL field, so spent tickets are deleted.
      expireAt: Timestamp.fromMillis(expiresAt),
      uses: 0,
    });
  return {
    upload_url: pictureUploadUrl(),
    upload_url_fallback: hostingUploadUrl(),
    ticket,
    page_url: `${publicOrigin()}/claude-pictures#${ticket}`,
    expires_at: new Date(expiresAt).toISOString(),
    how_to_send: `POST each file as the raw request body. Send the headers Authorization: Bearer <ticket>, Content-Type: the image type, and X-File-Name: the file name. Example: curl -sS -X POST <upload_url> -H "Authorization: Bearer <ticket>" -H "Content-Type: image/png" -H "X-File-Name: slide1.png" --data-binary @slide1.png. The reply holds the picture's ref.`,
    if_you_cannot_send: `Give the teacher page_url. They drop or paste the pictures there. Then call list_uploaded_pictures.`,
    limits:
      'PNG, JPEG, GIF or WebP. Up to 8 MB each, and 5 MB for flashcards. At most 20 pictures per tool call.',
  };
}

interface TicketDoc {
  uid: string;
  email: string;
  grantId: string;
  expiresAt: number;
  uses?: number;
}

type PruneOutcome = 'trashed' | 'failed' | 'skipped';

/** Trashes one picture's Drive file, then its doc; only a Drive refusal is counted on the doc. */
async function prunePicture(
  d: QueryDocumentSnapshot,
  token: string | null
): Promise<PruneOutcome> {
  const { driveId, pruneFailures } = d.data() as Partial<PictureDoc>;
  // No token says nothing about the file, so it waits for a later run without a strike.
  if (driveId && !token) return 'skipped';
  // The doc is the only pointer to the file, so it stays until the trash succeeds.
  if (driveId && token && !(await tryTrashDriveFile(token, driveId))) {
    await d.ref.update({ pruneFailures: (pruneFailures ?? 0) + 1 });
    return 'failed';
  }
  await d.ref.delete();
  return 'trashed';
}

const givenUp = (d: QueryDocumentSnapshot) =>
  ((d.data() as Partial<PictureDoc>).pruneFailures ?? 0) >= PRUNE_MAX_FAILURES;

/** Trashes the teacher's week-old uploaded pictures and their docs; never fails the caller. */
export async function pruneOldPictures(
  ctx: ToolContext,
  token: string,
  now = Date.now()
): Promise<void> {
  try {
    // The token is known good here, so given-up pictures get another try; paging keeps stuck ones from starving the rest.
    let last: QueryDocumentSnapshot | undefined;
    for (let page = 0; page < PRUNE_PAGES; page += 1) {
      let query = picturesOf(ctx.db, ctx.uid)
        .where('createdAt', '<', now - PICTURE_KEEP_MS)
        .orderBy('createdAt')
        .limit(PRUNE_LIMIT);
      if (last) query = query.startAfter(last);
      const snap = await query.get();
      if (snap.empty) return;
      last = snap.docs[snap.docs.length - 1];
      await mapWithConcurrency(
        snap.docs,
        PRUNE_CONCURRENCY,
        async (d) => void (await prunePicture(d, token))
      );
      if (snap.docs.length < PRUNE_LIMIT) return;
    }
  } catch (err) {
    console.warn(
      `[pictureUploads] prune failed for ${ctx.uid}: ${String(err)}`
    );
  }
}

/** Every teacher's week-old pictures, for those who never upload again before the doc TTL drops the pointer. */
export async function sweepOldPictures(
  db: Firestore,
  now = Date.now(),
  tokenFor: (uid: string) => Promise<string> = driveTokenFor
): Promise<{
  scanned: number;
  trashed: number;
  failed: number;
  skipped: number;
}> {
  const tokens = new Map<string, Promise<string | null>>();
  const tokenOf = (uid: string) => {
    let token = tokens.get(uid);
    if (!token) {
      token = tokenFor(uid).catch(() => null);
      tokens.set(uid, token);
    }
    return token;
  };
  const result = { scanned: 0, trashed: 0, failed: 0, skipped: 0 };
  let attempted = 0;
  let last: QueryDocumentSnapshot | undefined;
  // Given-up docs are read past, not counted against the attempt cap, so they never starve newer pictures.
  while (attempted < SWEEP_MAX_DOCS && result.scanned < SWEEP_MAX_READS) {
    let query = db
      .collectionGroup(PICTURES)
      .where('createdAt', '<', now - PICTURE_KEEP_MS)
      .orderBy('createdAt')
      .limit(SWEEP_PAGE);
    if (last) query = query.startAfter(last);
    const snap = await query.get();
    if (snap.empty) break;
    result.scanned += snap.size;
    last = snap.docs[snap.size - 1];
    const live = snap.docs
      .filter((d) => !givenUp(d))
      .slice(0, SWEEP_MAX_DOCS - attempted);
    attempted += live.length;
    await mapWithConcurrency(live, PRUNE_CONCURRENCY, async (d) => {
      const uid = d.ref.parent.parent?.id;
      try {
        result[await prunePicture(d, uid ? await tokenOf(uid) : null)] += 1;
      } catch (err) {
        result.failed += 1;
        console.warn(`[pictureUploads] sweep failed: ${String(err)}`);
      }
    });
    if (snap.size < SWEEP_PAGE) break;
  }
  return result;
}

export type UploadOutcome =
  | { status: 200; body: { ref: string; name: string; type: string } }
  | { status: 400 | 401 | 403 | 413 | 415; body: { error: string } };

/** Saves one posted picture to the ticket owner's Drive; the ticket is the only credential. */
export async function savePictureUpload(
  db: Firestore,
  input: { ticket: string; body: Buffer | undefined; fileName?: string },
  now = Date.now()
): Promise<UploadOutcome> {
  const ref = db.collection(PICTURE_UPLOAD_TICKETS).doc(hashOf(input.ticket));
  const usable = (data: TicketDoc | undefined): data is TicketDoc =>
    !!data &&
    data.expiresAt >= now &&
    (data.uses ?? 0) < MAX_UPLOADS_PER_TICKET;
  const spent: UploadOutcome = {
    status: 401,
    body: {
      error:
        'This upload link expired or was used up. Ask Claude for a new one.',
    },
  };
  const owner = (await ref.get()).data() as TicketDoc | undefined;
  if (!usable(owner)) return spent;
  const ctx: ToolContext = {
    db,
    uid: owner.uid,
    email: owner.email,
    grantId: owner.grantId,
  };
  const grant = await grantRef(db, ctx.uid, ctx.grantId).get();
  if (
    !grant.exists ||
    grant.get('revokedAt') != null ||
    (await isDeactivatedOperatorMember(db, ctx.email))
  )
    return {
      status: 403,
      body: { error: 'This SpartBoard connection can no longer add pictures.' },
    };
  const bytes = input.body;
  if (!bytes || bytes.length === 0)
    return { status: 400, body: { error: 'The picture was empty.' } };
  if (bytes.length > MAX_UPLOAD_BYTES)
    return { status: 413, body: { error: 'The picture is over 8 MB.' } };
  const type = sniffImageType(bytes);
  if (!type)
    return {
      status: 415,
      body: { error: 'Use a PNG, JPEG, GIF or WebP picture.' },
    };
  // Counted only once the picture is valid, in a transaction so parallel posts can't pass the cap.
  const counted = await db.runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data() as TicketDoc | undefined;
    if (!usable(data)) return false;
    tx.update(ref, { uses: (data.uses ?? 0) + 1 });
    return true;
  });
  if (!counted) return spent;
  const id = randomBytes(12).toString('base64url');
  const name = cleanName(input.fileName, `picture-${id.slice(0, 6)}`, type);
  const token = await driveTokenFor(ctx.uid);
  const driveId = await uploadPrivateImage(
    token,
    await claudePictureFolder(token),
    bytes,
    type,
    name
  );
  const doc: PictureDoc = {
    uid: ctx.uid,
    driveId,
    mimeType: type,
    name,
    bytes: bytes.length,
    createdAt: now,
  };
  await picturesOf(db, ctx.uid)
    .doc(id)
    .set({ ...doc, expireAt: Timestamp.fromMillis(now + PICTURE_DOC_TTL_MS) });
  return { status: 200, body: { ref: `picture:${id}`, name, type } };
}

/** A readable file name with the right extension, from whatever the client sent. */
export function cleanName(
  raw: string | undefined,
  fallback: string,
  type: string
): string {
  let decoded = raw ?? '';
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep the raw header when it isn't URI-encoded.
  }
  const base =
    decoded
      // eslint-disable-next-line no-control-regex -- strips control characters from a client file name
      .replace(/[/\\:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\.[A-Za-z0-9]{1,5}$/, '')
      .trim()
      .slice(0, 80) || fallback;
  return `${base}.${EXTENSIONS[type]}`;
}

/** The teacher's own uploaded picture behind a `picture:` ref. */
export async function resolvePicture(
  ctx: ToolContext,
  ref: string
): Promise<PictureDoc> {
  const id = PICTURE_REF.exec(ref)?.[1];
  if (!id) throw new ToolError(`"${ref}" is not a picture ref.`);
  const snap = await picturesOf(ctx.db, ctx.uid).doc(id).get();
  const data = snap.data() as PictureDoc | undefined;
  if (!data || data.uid !== ctx.uid)
    throw new ToolError(
      `No picture matches ${ref}. Call list_uploaded_pictures for current refs.`
    );
  return data;
}

/** Bytes of a teacher's uploaded picture, read back from their Drive. */
export async function pictureBytes(
  ctx: ToolContext,
  picture: PictureDoc
): Promise<{ contentType: string; body: Buffer }> {
  const { data } = await readDriveBytes(
    await driveTokenFor(ctx.uid),
    picture.driveId
  );
  return { contentType: picture.mimeType, body: data };
}

/** Pictures one tool call may copy, so Drive's rate limit isn't hit. */
export const MAX_PICTURES_PER_CALL = 20;
const COPY_CONCURRENCY = 4;

/** Checks the flag, each ref and its size before anything is written. */
export async function checkPictures(
  ctx: ToolContext,
  refs: readonly string[],
  maxBytes = MAX_UPLOAD_BYTES
): Promise<PictureDoc[]> {
  if (refs.length === 0) return [];
  if (refs.length > MAX_PICTURES_PER_CALL)
    throw new ToolError(
      `Add at most ${MAX_PICTURES_PER_CALL} pictures per call. Send the rest in another call.`
    );
  const pictures = await Promise.all(
    refs.map((ref) => resolvePicture(ctx, ref))
  );
  const big = pictures.findIndex((p) => p.bytes > maxBytes);
  if (big >= 0)
    throw new ToolError(
      `${refs[big]} is over ${Math.floor(maxBytes / 1024 / 1024)} MB, too big here. Ask the teacher for a smaller picture.`
    );
  return pictures;
}

/** Shared copies of the teacher's pictures in one Assets folder, made a few at a time and all trashed if one fails. */
export async function copyPicturesTo(
  ctx: ToolContext,
  token: string,
  folder: string,
  refs: readonly string[],
  maxBytes = MAX_UPLOAD_BYTES
): Promise<{ ref: string; driveId: string; name: string }[]> {
  const pictures = await checkPictures(ctx, refs, maxBytes);
  if (pictures.length === 0) return [];
  const folderId = await assetFolder(token, folder);
  const stamp = Date.now();
  const made: string[] = [];
  for (let start = 0; start < pictures.length; start += COPY_CONCURRENCY) {
    const results = await Promise.allSettled(
      pictures
        .slice(start, start + COPY_CONCURRENCY)
        .map((p, k) =>
          copyPictureShared(
            token,
            folderId,
            p.driveId,
            `claude-${stamp}-${start + k + 1}-${p.name}`
          )
        )
    );
    for (const r of results) if (r.status === 'fulfilled') made.push(r.value);
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) {
      await Promise.all(made.map((id) => trashDriveFile(token, id)));
      throw failed.reason;
    }
  }
  return refs.map((ref, i) => ({
    ref,
    driveId: made[i],
    name: pictures[i].name,
  }));
}

async function listPictures(ctx: ToolContext, now = Date.now()) {
  const snap = await picturesOf(ctx.db, ctx.uid)
    .where('createdAt', '>=', now - LIST_WINDOW_MS)
    .orderBy('createdAt', 'desc')
    .limit(LIST_LIMIT)
    .get();
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as PictureDoc) }))
    .reverse();
}

export function registerPictureTools(server: McpServer, ctx: ToolContext) {
  server.registerTool(
    'start_picture_upload',
    {
      title: 'Add pictures from the chat',
      description:
        'Use this when the teacher shares pictures in the chat and wants them in SpartBoard. It returns an upload ticket, good for 30 minutes. If you can run code and reach upload_url, send each attached file there yourself. Otherwise give the teacher page_url to drop the pictures in. Each saved picture gets a ref like picture:abc. Use refs in Guided Learning slides, the add_picture field of quiz and bank questions, or the term_picture and definition_picture fields of flashcards.',
      inputSchema: {},
      annotations: CREATES,
    },
    () => run('start_picture_upload', ctx, async () => issueUploadTicket(ctx))
  );

  server.registerTool(
    'list_uploaded_pictures',
    {
      title: 'List pictures the teacher added',
      description:
        "Lists pictures added in the last 24 hours, oldest first, with each one's ref. Set show_pictures to see the newest few, to tell which is which.",
      inputSchema: {
        show_pictures: z.boolean().optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ show_pictures }): Promise<CallToolResult> => {
      const images: { ref: string; data: string; mimeType: string }[] = [];
      const result = await run('list_uploaded_pictures', ctx, async () => {
        const pictures = await listPictures(ctx);
        if (show_pictures) {
          const token = await driveTokenFor(ctx.uid);
          let total = 0;
          for (const p of pictures.slice(-SHOW_LIMIT).reverse()) {
            if (p.bytes > SHOW_MAX_BYTES || total + p.bytes > SHOW_TOTAL_BYTES)
              continue;
            total += p.bytes;
            const { data } = await readDriveBytes(token, p.driveId).catch(
              () => ({ data: null })
            );
            if (data)
              images.push({
                ref: `picture:${p.id}`,
                data: data.toString('base64'),
                mimeType: p.mimeType,
              });
          }
        }
        return {
          pictures: pictures.map((p) => ({
            ref: `picture:${p.id}`,
            name: p.name,
            type: p.mimeType,
            uploaded_at: new Date(p.createdAt).toISOString(),
          })),
          ...(pictures.length === 0
            ? {
                note: 'No pictures yet. Ask the teacher to finish on the upload page, then check again.',
              }
            : {}),
        };
      });
      if (result.isError || images.length === 0) return result;
      return {
        ...result,
        content: [
          ...result.content,
          ...images.flatMap(({ ref, data, mimeType }) => [
            { type: 'text' as const, text: ref },
            { type: 'image' as const, data, mimeType },
          ]),
        ],
      };
    }
  );
}

/** Mirrors MAX_FLASHCARD_IMAGE_BYTES in utils/flashcardImages.ts. */
export const MAX_CARD_PICTURE_BYTES = 5 * 1024 * 1024;

export interface CardPictureInput {
  term_picture?: string | null;
  definition_picture?: string | null;
}

/** Sets or clears card pictures from refs; returns a cleanup that trashes the new copies if the save fails. */
export async function applyCardPictures(
  ctx: ToolContext,
  inputs: readonly CardPictureInput[],
  cards: { termImageUrl?: string; definitionImageUrl?: string }[]
): Promise<() => Promise<void>> {
  const wanted: { card: number; side: 'term' | 'definition'; ref: string }[] =
    [];
  const clears: { card: number; side: 'term' | 'definition' }[] = [];
  inputs.forEach((input, i) => {
    for (const side of ['term', 'definition'] as const) {
      const value = input[`${side}_picture`];
      if (value === null) clears.push({ card: i, side });
      else if (value !== undefined) wanted.push({ card: i, side, ref: value });
    }
  });
  if (wanted.length === 0 && clears.length === 0)
    return () => Promise.resolve();
  clears.forEach((c) => delete cards[c.card][`${c.side}ImageUrl`]);
  if (wanted.length === 0) return () => Promise.resolve();
  const token = await driveTokenFor(ctx.uid);
  const copies = await copyPicturesTo(
    ctx,
    token,
    'FlashcardImages',
    wanted.map((w) => w.ref),
    MAX_CARD_PICTURE_BYTES
  );
  wanted.forEach((w, i) => {
    cards[w.card][`${w.side}ImageUrl`] =
      `https://lh3.googleusercontent.com/d/${copies[i].driveId}`;
  });
  return async () => {
    await Promise.all(copies.map((c) => trashDriveFile(token, c.driveId)));
  };
}
