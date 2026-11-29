// Import inbox (docs/plans/IMPORT.md D14, D16, D18): the extension's Send to SpartBoard posts a read page with a Google token.
import { isLiveAdmin } from './authz';
import './functionsInit';
import { onRequest } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { createHash } from 'node:crypto';
import { isDistrictStaffEmail } from './districtStaff';
import {
  DISTRICT_DOMAIN,
  EXTENSION_OAUTH_CLIENTS,
  ExtensionCallError,
  bearerToken,
  fetchTokenInfo,
  verifiedTokenEmail,
  type TokenInfo,
} from './extensionAuth';
import { trustedUidForEmail } from './trustedSignIn';
import {
  IMPORT_INBOX_COLLECTION,
  IMPORT_INBOX_TTL_MS,
  IMPORT_CARD_LANGUAGE,
  IMPORT_CARDS_LEFT_OUT,
  IMPORT_MAX_BLOCKS,
  GOOGLE_FORM_ID,
  IMPORT_FORM_LEFT_OUT,
  IMPORT_FORM_QUESTION_KINDS,
  IMPORT_MAX_FORM_ITEMS,
  IMPORT_MAX_FORM_OPTIONS,
  IMPORT_MAX_FORM_TEXT_CHARS,
  IMPORT_MAX_CARDS,
  IMPORT_MAX_CARD_TEXT_CHARS,
  IMPORT_MAX_DISCUSSION_CHARS,
  IMPORT_MAX_RUBRIC_CRITERIA,
  IMPORT_MAX_RUBRIC_LEVELS,
  IMPORT_MAX_RUBRIC_TEXT_CHARS,
  IMPORT_MAX_BLOCK_CHARS,
  IMPORT_MAX_IMAGES,
  IMPORT_MAX_INBOX_ITEMS,
  IMPORT_MAX_REASON_CHARS,
  IMPORT_MAX_TABLE_CELLS,
  IMPORT_MAX_TABLE_ROWS,
  IMPORT_MAX_TEXT_CHARS,
  IMPORT_MAX_TITLE_CHARS,
  IMPORT_MAX_URL_CHARS,
  IMPORT_MAX_VIDEO_CHOICES,
  IMPORT_MAX_VIDEO_SECONDS,
  IMPORT_MAX_VIDEO_STOPS,
  IMPORT_MAX_VIDEO_TEXT_CHARS,
  IMPORT_PLATFORM_ID,
  IMPORT_VIDEO_LEFT_OUT,
  IMPORT_READER_FAILURES_COLLECTION,
  IMPORT_READER_FAILURE_TTL_MS,
  IMPORT_SEND_BLOCK_LIST_DOC,
  UNIVERSAL_IMPORT_FEATURE,
  IMPORT_SEND_FEATURE,
  YOUTUBE_VIDEO_ID,
  isUrlBlocked,
  resolveBlockPatterns,
  type ImportBlock,
  type ImportCardSet,
  type ImportDiscussion,
  type ImportRubric,
  type ImportRubricLevel,
  type ImportForm,
  type ImportFormItem,
  type ImportFormQuestion,
  type ImportFormOption,
  type ImportImage,
  type ImportReaderFailure,
  type ImportSendReply,
  type ImportSendRequest,
  type ImportStatusReply,
  type ImportVideoLesson,
  type ImportVideoStop,
} from './import/shared.gen';
import { safeErr } from './safeLog';

type Firestore = admin.firestore.Firestore;

const SIGN_IN = 'Sign in to Chrome with your Orono account.';
const MAX_DOC_BYTES = 900_000;

const fail = (status: number, message: string) =>
  new ExtensionCallError(status, message);
const malformed = (what: string) =>
  fail(400, `That page is malformed: ${what}.`);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function text(v: unknown, max: number, what: string): string {
  if (typeof v !== 'string' || v.length > max) throw malformed(what);
  return v;
}

function httpUrl(v: unknown, what: string): string {
  const raw = text(v, IMPORT_MAX_URL_CHARS, what);
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw malformed(what);
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw malformed(what);
  if (u.username || u.password) throw malformed(what);
  // The fragment never reaches a server; query params stay, since signed picture links need them.
  const hash = raw.indexOf('#');
  return hash < 0 ? raw : raw.slice(0, hash);
}

const SECRET_NAMES = new Set([
  'auth',
  'code',
  'key',
  'sig',
  'jwt',
  'policy',
  'key-pair-id',
  'phpsessid',
  'jsessionid',
  'awsaccesskeyid',
]);
const SECRET_WORDS = new Set([
  'secret',
  'signature',
  'credential',
  'credentials',
  'password',
  'passwd',
]);
// Pagination cursors are named like tokens but carry no sign-in.
const CURSOR_WORDS = new Set([
  'page',
  'next',
  'continuation',
  'cursor',
  'sync',
]);

/** True for a query param that carries a credential: names split on `-`, `_` and camelCase. */
export function isSecretParam(name: string): boolean {
  const lower = name.toLowerCase();
  if (SECRET_NAMES.has(lower) || /^x-(amz|goog)-/.test(lower)) return true;
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[\s_.-]+/)
    .filter(Boolean);
  const last = words[words.length - 1] ?? '';
  const pairs = words.slice(1).map((w, i) => `${words[i]} ${w}`);
  return (
    words.some((w) => SECRET_WORDS.has(w)) ||
    ([
      'token',
      'apikey',
      'accesskey',
      'sessionid',
      'sessid',
      'session',
    ].includes(last) &&
      !(last === 'token' && words.some((w) => CURSOR_WORDS.has(w)))) ||
    pairs.some((p) =>
      ['api key', 'access key', 'session id', 'private key'].includes(p)
    )
  );
}

/** The page URL without its fragment or sign-in tokens, which the teacher never meant to send. */
export function storedUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = '';
  for (const name of [...u.searchParams.keys()])
    if (isSecretParam(name)) u.searchParams.delete(name);
  return u.toString();
}

function parseBlock(v: unknown, i: number): ImportBlock {
  const what = `block ${i + 1}`;
  if (!isObj(v)) throw malformed(what);
  if (v.type === 'table') {
    if (!Array.isArray(v.rows) || v.rows.length > IMPORT_MAX_TABLE_ROWS)
      throw malformed(what);
    return {
      type: 'table',
      rows: v.rows.map((r) => {
        if (
          !isObj(r) ||
          !Array.isArray(r.cells) ||
          r.cells.length > IMPORT_MAX_TABLE_CELLS
        )
          throw malformed(what);
        return {
          cells: r.cells.map((c) => text(c, IMPORT_MAX_BLOCK_CHARS, what)),
        };
      }),
    };
  }
  const body = text(v.text, IMPORT_MAX_BLOCK_CHARS, what);
  if (v.type === 'heading') {
    const level = v.level;
    if (
      !Number.isInteger(level) ||
      (level as number) < 1 ||
      (level as number) > 6
    )
      throw malformed(what);
    return { type: 'heading', level: level as number, text: body };
  }
  if (v.type === 'paragraph' || v.type === 'listItem' || v.type === 'quote')
    return { type: v.type, text: body };
  throw malformed(what);
}

// An empty cell still counts one, so a page of empty tables can't dodge the cap.
const blockChars = (b: ImportBlock) =>
  b.type === 'table'
    ? b.rows.reduce(
        (n, r) => n + 1 + r.cells.reduce((m, c) => m + 1 + c.length, 0),
        0
      )
    : b.text.length;

// A picture whose address carries a sign-in is left out; it must not fail the whole send.
function hasCredentials(v: unknown): boolean {
  if (!isObj(v) || typeof v.url !== 'string') return false;
  try {
    const u = new URL(v.url);
    return !!(u.username || u.password);
  } catch {
    return false;
  }
}

function parseImage(v: unknown, i: number): ImportImage {
  const what = `image ${i + 1}`;
  if (!isObj(v)) throw malformed(what);
  const url = httpUrl(v.url, what);
  if (v.alt === undefined) return { url };
  return { url, alt: text(v.alt, 500, what) };
}

function platformId(v: unknown, what: string): string {
  if (typeof v !== 'string' || !IMPORT_PLATFORM_ID.test(v))
    throw malformed(what);
  return v;
}

function parseReaderFailure(v: unknown): ImportReaderFailure | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw malformed('reader failure');
  return {
    platform: platformId(v.platform, 'reader failure'),
    reason: text(v.reason, IMPORT_MAX_REASON_CHARS, 'reader failure'),
  };
}

function seconds(v: unknown, what: string): number {
  if (
    typeof v !== 'number' ||
    !Number.isFinite(v) ||
    v < 0 ||
    v > IMPORT_MAX_VIDEO_SECONDS
  )
    throw malformed(what);
  return v;
}

function parseStop(v: unknown, i: number): ImportVideoStop {
  const what = `video stop ${i + 1}`;
  if (!isObj(v)) throw malformed(what);
  const time = seconds(v.time, what);
  const body = text(v.text, IMPORT_MAX_VIDEO_TEXT_CHARS, what);
  const image = v.image === undefined ? undefined : httpUrl(v.image, what);
  if (image !== undefined && !image.startsWith('https://'))
    throw malformed(what);
  const extra = image !== undefined ? { image } : {};
  if (v.kind === 'open' || v.kind === 'note')
    return { kind: v.kind, time, text: body, ...extra };
  if (
    v.kind !== 'choice' ||
    !Array.isArray(v.choices) ||
    v.choices.length > IMPORT_MAX_VIDEO_CHOICES
  )
    throw malformed(what);
  return {
    kind: 'choice',
    time,
    text: body,
    ...extra,
    choices: v.choices.map((c) => {
      if (!isObj(c) || typeof c.correct !== 'boolean') throw malformed(what);
      return {
        text: text(c.text, IMPORT_MAX_VIDEO_TEXT_CHARS, what),
        correct: c.correct,
      };
    }),
  };
}

function counts<K extends string>(
  v: unknown,
  kinds: readonly K[],
  what: string
): Partial<Record<K, number>> | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw malformed(what);
  const out: Partial<Record<K, number>> = {};
  for (const kind of kinds) {
    const n = v[kind];
    if (n === undefined) continue;
    if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > 10_000)
      throw malformed(what);
    if ((n as number) > 0) out[kind] = n as number;
  }
  return Object.keys(out).length ? out : undefined;
}

function parseVideo(v: unknown): ImportVideoLesson | undefined {
  if (v === undefined) return undefined;
  if (
    !isObj(v) ||
    typeof v.youtubeId !== 'string' ||
    !YOUTUBE_VIDEO_ID.test(v.youtubeId) ||
    !Array.isArray(v.stops) ||
    v.stops.length > IMPORT_MAX_VIDEO_STOPS
  )
    throw malformed('video');
  const start = v.start === undefined ? undefined : seconds(v.start, 'video');
  const end = v.end === undefined ? undefined : seconds(v.end, 'video');
  if (start !== undefined && end !== undefined && end <= start)
    throw malformed('video');
  const leftOut = counts(v.leftOut, IMPORT_VIDEO_LEFT_OUT, 'video');
  return {
    youtubeId: v.youtubeId,
    ...(start !== undefined ? { start } : {}),
    ...(end !== undefined ? { end } : {}),
    stops: v.stops.map(parseStop),
    ...(leftOut ? { leftOut } : {}),
  };
}

function cardLanguage(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || !IMPORT_CARD_LANGUAGE.test(v))
    throw malformed('cards');
  return v;
}

function parseCards(v: unknown): ImportCardSet | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v) || !Array.isArray(v.cards) || v.cards.length > IMPORT_MAX_CARDS)
    throw malformed('cards');
  const termLanguage = cardLanguage(v.termLanguage);
  const definitionLanguage = cardLanguage(v.definitionLanguage);
  const leftOut = counts(v.leftOut, IMPORT_CARDS_LEFT_OUT, 'cards');
  return {
    cards: v.cards.map((c, i) => {
      if (!isObj(c)) throw malformed(`card ${i + 1}`);
      return {
        term: text(c.term, IMPORT_MAX_CARD_TEXT_CHARS, `card ${i + 1}`),
        definition: text(
          c.definition,
          IMPORT_MAX_CARD_TEXT_CHARS,
          `card ${i + 1}`
        ),
      };
    }),
    ...(termLanguage ? { termLanguage } : {}),
    ...(definitionLanguage ? { definitionLanguage } : {}),
    ...(leftOut ? { leftOut } : {}),
  };
}

function httpsUrl(v: unknown, what: string): string {
  const url = httpUrl(v, what);
  if (!url.startsWith('https://')) throw malformed(what);
  return url;
}

function formText(v: unknown, what: string): string {
  return text(v, IMPORT_MAX_FORM_TEXT_CHARS, what);
}

function formNumber(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 10_000)
    throw malformed(what);
  return v;
}

function formStrings(v: unknown, what: string): string[] {
  if (!Array.isArray(v) || v.length > IMPORT_MAX_FORM_OPTIONS)
    throw malformed(what);
  return v.map((s) => formText(s, what));
}

function parseFormOption(v: unknown, what: string): ImportFormOption {
  if (!isObj(v)) throw malformed(what);
  const option: ImportFormOption = { text: formText(v.text, what) };
  if (v.image !== undefined) option.image = httpsUrl(v.image, what);
  return option;
}

const FORM_KINDS: readonly string[] = IMPORT_FORM_QUESTION_KINDS;

function parseFormItem(v: unknown, i: number): ImportFormItem {
  const what = `form item ${i + 1}`;
  if (!isObj(v)) throw malformed(what);
  const body = formText(v.text, what);
  if (v.kind === 'image')
    return { kind: 'image', text: body, image: httpsUrl(v.image, what) };
  if (typeof v.kind !== 'string' || !FORM_KINDS.includes(v.kind))
    throw malformed(what);
  const item: ImportFormQuestion = {
    kind: v.kind as ImportFormQuestion['kind'],
    text: body,
  };
  if (v.description !== undefined)
    item.description = formText(v.description, what);
  if (v.options !== undefined) {
    if (!Array.isArray(v.options) || v.options.length > IMPORT_MAX_FORM_OPTIONS)
      throw malformed(what);
    item.options = v.options.map((o) => parseFormOption(o, what));
  }
  if (v.rows !== undefined) item.rows = formStrings(v.rows, what);
  if (v.correct !== undefined) item.correct = formStrings(v.correct, what);
  if (v.low !== undefined) item.low = formNumber(v.low, what);
  if (v.high !== undefined) item.high = formNumber(v.high, what);
  if (v.points !== undefined) item.points = formNumber(v.points, what);
  if (v.lowLabel !== undefined) item.lowLabel = formText(v.lowLabel, what);
  if (v.highLabel !== undefined) item.highLabel = formText(v.highLabel, what);
  if (v.image !== undefined) item.image = httpsUrl(v.image, what);
  return item;
}

function parseForm(v: unknown): ImportForm | undefined {
  if (v === undefined) return undefined;
  if (
    !isObj(v) ||
    !Array.isArray(v.items) ||
    v.items.length > IMPORT_MAX_FORM_ITEMS
  )
    throw malformed('form');
  if (
    v.formId !== undefined &&
    (typeof v.formId !== 'string' || !GOOGLE_FORM_ID.test(v.formId))
  )
    throw malformed('form');
  const leftOut = counts(v.leftOut, IMPORT_FORM_LEFT_OUT, 'form');
  return {
    ...(typeof v.formId === 'string' ? { formId: v.formId } : {}),
    items: v.items.map(parseFormItem),
    ...(leftOut ? { leftOut } : {}),
  };
}

function rubricText(v: unknown, what: string): string {
  return text(v, IMPORT_MAX_RUBRIC_TEXT_CHARS, what);
}

function optionalRubricText(
  v: unknown,
  what: string
): { description?: string } {
  return v === undefined ? {} : { description: rubricText(v, what) };
}

function parseRubricLevel(v: unknown, what: string): ImportRubricLevel {
  if (!isObj(v)) throw malformed(what);
  const points = v.points;
  if (
    points !== null &&
    (typeof points !== 'number' ||
      !Number.isFinite(points) ||
      points < 0 ||
      points > 10_000)
  )
    throw malformed(what);
  return {
    label: rubricText(v.label, what),
    points,
    ...optionalRubricText(v.description, what),
  };
}

function parseRubric(v: unknown): ImportRubric | undefined {
  if (v === undefined) return undefined;
  if (
    !isObj(v) ||
    !Array.isArray(v.criteria) ||
    v.criteria.length === 0 ||
    v.criteria.length > IMPORT_MAX_RUBRIC_CRITERIA
  )
    throw malformed('rubric');
  return {
    ...optionalRubricText(v.description, 'rubric'),
    criteria: v.criteria.map((c, i) => {
      const what = `rubric row ${i + 1}`;
      if (
        !isObj(c) ||
        !Array.isArray(c.levels) ||
        c.levels.length > IMPORT_MAX_RUBRIC_LEVELS
      )
        throw malformed(what);
      return {
        name: rubricText(c.name, what),
        ...optionalRubricText(c.description, what),
        levels: c.levels.map((l) => parseRubricLevel(l, what)),
      };
    }),
  };
}

function parseDiscussion(v: unknown): ImportDiscussion | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw malformed('discussion');
  const prompt = text(v.prompt, IMPORT_MAX_DISCUSSION_CHARS, 'discussion');
  if (!prompt.trim()) throw malformed('discussion');
  return { prompt };
}

/** Checks everything the extension sends; unknown fields are dropped, never stored. */
export function parseSendRequest(body: unknown): ImportSendRequest {
  if (!isObj(body)) throw malformed('body');
  if (!Array.isArray(body.blocks) || body.blocks.length === 0)
    throw fail(400, 'That page has nothing to import.');
  if (body.blocks.length > IMPORT_MAX_BLOCKS)
    throw fail(413, 'This page is too long to send at once.');
  const blocks = body.blocks.map(parseBlock);
  if (blocks.reduce((n, b) => n + blockChars(b), 0) > IMPORT_MAX_TEXT_CHARS)
    throw fail(413, 'This page is too long to send at once.');
  const images = body.images ?? [];
  if (!Array.isArray(images) || images.length > IMPORT_MAX_IMAGES)
    throw malformed('images');
  if (typeof body.selectionOnly !== 'boolean') throw malformed('selection');
  const title = text(body.title, IMPORT_MAX_TITLE_CHARS, 'title').trim();
  if (!title) throw malformed('title');
  const readerFailure = parseReaderFailure(body.readerFailure);
  const video = parseVideo(body.video);
  const cards = parseCards(body.cards);
  const form = parseForm(body.form);
  const rubric = parseRubric(body.rubric);
  const discussion = parseDiscussion(body.discussion);
  return {
    url: storedUrl(httpUrl(body.url, 'url')),
    title,
    platform: platformId(body.platform, 'platform'),
    selectionOnly: body.selectionOnly,
    blocks,
    images: images.filter((v) => !hasCredentials(v)).map(parseImage),
    ...(readerFailure ? { readerFailure } : {}),
    ...(video ? { video } : {}),
    ...(cards ? { cards } : {}),
    ...(form ? { form } : {}),
    ...(rubric ? { rubric } : {}),
    ...(discussion ? { discussion } : {}),
  };
}

/** A form's pictures hosted on a blocked site are dropped; a picture-only item goes with its picture. */
function formWithoutBlocked(form: ImportForm, patterns: string[]): ImportForm {
  const ok = (url: string | undefined) => !url || !isUrlBlocked(url, patterns);
  const items = form.items.flatMap((item): ImportFormItem[] => {
    if (item.kind === 'image') return ok(item.image) ? [item] : [];
    const next = { ...item };
    if (!ok(next.image)) delete next.image;
    if (next.options)
      next.options = next.options.map((o) => {
        if (ok(o.image)) return o;
        return { text: o.text };
      });
    return [next];
  });
  return { ...form, items };
}

/** The same content from the same page replaces its unsaved copy instead of piling up. */
export const sendId = (send: ImportSendRequest): string =>
  createHash('sha256')
    .update(
      JSON.stringify([
        send.url,
        send.selectionOnly,
        send.blocks,
        send.images,
        send.video ?? null,
        send.cards ?? null,
        send.form ?? null,
        // Only when present, so every earlier Send keeps its id.
        ...(send.rubric || send.discussion
          ? [send.rubric ?? null, send.discussion ?? null]
          : []),
      ])
    )
    .digest('hex')
    .slice(0, 40);

/** Origin and first path segment only: the rest of a URL can carry student ids. */
export function failureUrl(url: string): string {
  const u = new URL(url);
  const first = u.pathname.split('/').find((s) => s) ?? '';
  return `${u.origin}/${first}`;
}

export interface Importer {
  email: string;
  uid: string | null;
  enabled: boolean;
}

export interface ImporterDeps {
  clientId: string;
  tokenInfo: (token: string) => Promise<TokenInfo | null>;
  uidForEmail: (email: string) => Promise<string | null>;
  allowed: (email: string, uid: string | null) => Promise<boolean>;
}

/** The token's verified district email, its SpartBoard account and whether it has the flag. */
export async function checkImporter(
  token: string,
  deps: ImporterDeps
): Promise<Importer> {
  if (!deps.clientId) throw fail(503, 'Import is not set up yet.');
  const email = await verifiedTokenEmail(token, deps, DISTRICT_DOMAIN, SIGN_IN);
  const uid = await deps.uidForEmail(email);
  return { email, uid, enabled: await deps.allowed(email, uid) };
}

export interface ReaderFailureLog {
  uid: string;
  platform: string;
  reason: string;
  url: string;
  createdAt: number;
}

export interface ImportStore {
  blockPatterns: () => Promise<string[]>;
  /** Stores the page unless the teacher already has `cap` other waiting pages; false when full. */
  writeWithinCap: (
    uid: string,
    id: string,
    doc: object,
    expireAt: number,
    cap: number,
    now: number
  ) => Promise<boolean>;
  logFailure: (doc: ReaderFailureLog, expireAt: number) => Promise<void>;
}

export async function importStatus(
  importer: Importer,
  store: Pick<ImportStore, 'blockPatterns'>
): Promise<ImportStatusReply> {
  return {
    enabled: importer.enabled,
    hasAccount: !!importer.uid,
    blockPatterns: importer.enabled ? await store.blockPatterns() : [],
  };
}

/** Stores one read page for its teacher's Import screen. */
export async function receiveSend(
  body: unknown,
  importer: Importer,
  store: ImportStore,
  now = Date.now()
): Promise<ImportSendReply> {
  if (!importer.enabled)
    throw fail(403, "Import isn't available for your account yet.");
  if (!importer.uid)
    throw fail(
      403,
      'Open SpartBoard once with this account, then send the page again.'
    );
  const uid = importer.uid;
  const send = parseSendRequest(body);
  // D16: refused here too, so an out-of-date extension can't send a blocked page.
  const patterns = await store.blockPatterns();
  if (isUrlBlocked(send.url, patterns))
    throw fail(403, "Your district doesn't allow sending this page.");
  // A picture hosted on a blocked site (a student photo in the SIS) is dropped, not stored.
  const images = send.images.filter((img) => !isUrlBlocked(img.url, patterns));
  const video = send.video && {
    ...send.video,
    stops: send.video.stops.map((stop) => {
      if (!stop.image || !isUrlBlocked(stop.image, patterns)) return stop;
      const kept = { ...stop };
      delete kept.image;
      return kept;
    }),
  };
  const form = send.form && formWithoutBlocked(send.form, patterns);
  const kept = {
    images,
    ...(video ? { video } : {}),
    ...(form ? { form } : {}),
  };
  const id = sendId({ ...send, ...kept });
  const { readerFailure, ...rest } = send;
  const stored = { ...rest, ...kept };
  const doc = { ...stored, receivedAt: now };
  if (Buffer.byteLength(JSON.stringify(stored)) > MAX_DOC_BYTES)
    throw fail(413, 'This page is too long to send at once.');
  const placed = await store.writeWithinCap(
    uid,
    id,
    doc,
    now + IMPORT_INBOX_TTL_MS,
    IMPORT_MAX_INBOX_ITEMS,
    now
  );
  if (!placed)
    throw fail(429, 'Import the pages already waiting in SpartBoard first.');
  if (readerFailure)
    await store
      .logFailure(
        {
          uid,
          platform: readerFailure.platform,
          reason: readerFailure.reason,
          url: failureUrl(send.url),
          createdAt: now,
        },
        now + IMPORT_READER_FAILURE_TTL_MS
      )
      .catch((error: unknown) =>
        console.error('[importInbox] failure log write failed', safeErr(error))
      );
  return { id, blocks: send.blocks.length, images: images.length };
}

const inboxRef = (db: Firestore, uid: string) =>
  db.collection('users').doc(uid).collection(IMPORT_INBOX_COLLECTION);

function defaultDeps(db: Firestore): ImporterDeps {
  return {
    clientId: EXTENSION_OAUTH_CLIENTS[process.env.GCLOUD_PROJECT ?? ''] ?? '',
    tokenInfo: fetchTokenInfo,
    uidForEmail: trustedUidForEmail,
    allowed: async (email, uid) => {
      // Students share the district domain, so the flag alone can't admit an address.
      const staff =
        (await isDistrictStaffEmail(db, email)) ||
        (await isLiveAdmin(db, email));
      if (!staff) return false;
      const { isGlobalFeatureGranted } = await import('./featureGrant');
      const granted = (feature: string) =>
        isGlobalFeatureGranted(db, feature, email, uid ?? '');
      return (
        (await granted(UNIVERSAL_IMPORT_FEATURE)) &&
        (await granted(IMPORT_SEND_FEATURE))
      );
    },
  };
}

/** Counts what the Import screen shows: not yet expired and with a url and title. */
export function countLiveInboxItems(
  docs: { get: (field: string) => unknown }[],
  now: number
): number {
  const filled = (v: unknown) => typeof v === 'string' && v !== '';
  return docs.filter((d) => {
    const at = d.get('expireAt') as { toMillis?: () => number } | undefined;
    const expired = typeof at?.toMillis === 'function' && at.toMillis() <= now;
    return !expired && filled(d.get('url')) && filled(d.get('title'));
  }).length;
}

export function defaultStore(db: Firestore): ImportStore {
  return {
    blockPatterns: async () =>
      resolveBlockPatterns(
        (
          await db
            .collection('admin_settings')
            .doc(IMPORT_SEND_BLOCK_LIST_DOC)
            .get()
        ).data()
      ),
    writeWithinCap: (uid, id, doc, expireAt, cap, now) =>
      db.runTransaction(async (tx) => {
        const waiting = await tx.get(
          inboxRef(db, uid).select('url', 'title', 'expireAt')
        );
        const others = waiting.docs.filter((d) => d.id !== id);
        if (countLiveInboxItems(others, now) >= cap) return false;
        tx.set(inboxRef(db, uid).doc(id), {
          ...doc,
          expireAt: admin.firestore.Timestamp.fromMillis(expireAt),
        });
        return true;
      }),
    logFailure: async (doc, expireAt) => {
      // One row per teacher, platform and hour, so a stuck reader can't flood the log.
      const id = `${doc.uid}_${doc.platform}_${Math.floor(doc.createdAt / 3_600_000)}`;
      await db
        .collection(IMPORT_READER_FAILURES_COLLECTION)
        .doc(id)
        .set({
          ...doc,
          expireAt: admin.firestore.Timestamp.fromMillis(expireAt),
        });
    },
  };
}

type Handler = (
  body: unknown,
  importer: Importer,
  db: Firestore
) => Promise<unknown>;

const importerEndpoint = (handler: Handler) =>
  onRequest(
    {
      memory: '256MiB',
      timeoutSeconds: 60,
      invoker: 'public',
      maxInstances: 20,
    },
    async (req, res) => {
      try {
        if (req.method !== 'POST') throw fail(405, 'Use POST.');
        const db = admin.firestore();
        const importer = await checkImporter(
          bearerToken(req.get('authorization')),
          defaultDeps(db)
        );
        res.json(await handler(req.body, importer, db));
      } catch (error) {
        if (error instanceof ExtensionCallError) {
          res.status(error.status).json({ error: error.message });
          return;
        }
        console.error('[importInbox] failed:', safeErr(error));
        res.status(500).json({ error: 'Something went wrong.' });
      }
    }
  );

/** Whether the extension shows Send to SpartBoard, and the pages it must not read (D16). */
export const importStatusV1 = importerEndpoint((_body, importer, db) =>
  importStatus(importer, defaultStore(db))
);

export const importInboxV1 = importerEndpoint((body, importer, db) =>
  receiveSend(body, importer, defaultStore(db))
);
