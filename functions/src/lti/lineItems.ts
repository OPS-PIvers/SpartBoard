import {
  OPAQUE_REDIRECT_TYPE,
  SCHOOLOGY_LTI_SERVICE_HOST,
  SCHOOLOGY_TOOL_ID,
} from './config';
import { safeErr } from '../safeLog';

const NET_TIMEOUT_MS = 15000;
const LINEITEM_TYPE = 'application/vnd.ims.lis.v2.lineitem+json';
const LINEITEM_CONTAINER_TYPE =
  'application/vnd.ims.lis.v2.lineitemcontainer+json';
const SERVICES_PATH = `/lti-service/tool/${SCHOOLOGY_TOOL_ID}/services/`;
const SECTION_ID_RE = /^\d{1,20}$/;

export const TOOL_COLUMN_TAG = 'spartboard';

export interface SchoologySectionUrls {
  lineitemsUrl: string;
  membershipUrl: string;
}

export function isSchoologySectionId(contextId: string): boolean {
  return SECTION_ID_RE.test(contextId);
}

export function schoologySectionUrls(contextId: string): SchoologySectionUrls {
  if (!isSchoologySectionId(contextId)) {
    throw new Error('Invalid Schoology section id.');
  }
  const base = `https://${SCHOOLOGY_LTI_SERVICE_HOST}${SERVICES_PATH}`;
  return {
    lineitemsUrl: `${base}assignment-grade/v2p0/sections/${contextId}/lineitems`,
    membershipUrl: `${base}names-roles/v2p0/membership/${contextId}`,
  };
}

export function isSchoologyServiceUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return (
    parsed.protocol === 'https:' &&
    parsed.hostname === SCHOOLOGY_LTI_SERVICE_HOST &&
    parsed.port === '' &&
    parsed.username === '' &&
    parsed.password === '' &&
    parsed.pathname.startsWith(SERVICES_PATH)
  );
}

export function lineItemColumnId(lineitemUrl: string): string | null {
  try {
    const m = /\/lineitems\/(\d{1,20})(?:\/|$)/.exec(
      new URL(lineitemUrl).pathname
    );
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export function isLinkedSectionLineItem(lineitemUrl: string): boolean {
  try {
    return /\/lineitems\/\d{1,20}\/csm\/\d{1,20}\/?$/.test(
      new URL(lineitemUrl).pathname
    );
  } catch {
    return false;
  }
}

export interface LineItem {
  id: string;
  label: string;
  scoreMaximum: number;
  resourceId?: string;
  resourceLinkId?: string;
  tag?: string;
  [key: string]: unknown;
}

export class AgsRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly isRedirect: boolean
  ) {
    super(message);
    this.name = 'AgsRequestError';
  }
}

function assertServiceUrl(url: string): void {
  if (!isSchoologyServiceUrl(url)) {
    throw new AgsRequestError('Refused a non-Schoology AGS URL.', 0, false);
  }
}

async function agsFetch(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  accessToken: string,
  opts: { accept?: string; body?: unknown } = {}
): Promise<{ status: number; json: unknown }> {
  assertServiceUrl(url);
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(opts.accept ? { Accept: opts.accept } : {}),
        ...(opts.body !== undefined ? { 'Content-Type': LINEITEM_TYPE } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(NET_TIMEOUT_MS),
      redirect: 'manual',
    });
  } catch (err) {
    console.warn(
      `[agsLineItems] ${method} failed (network/timeout):`,
      safeErr(err)
    );
    throw new AgsRequestError(`AGS ${method} failed (network)`, 0, false);
  }
  const text = await res.text().catch(() => '');
  if (!res.ok) {
    const isRedirect = res.type === OPAQUE_REDIRECT_TYPE;
    throw new AgsRequestError(
      isRedirect
        ? `AGS ${method} refused redirect (SSRF guard)`
        : `AGS ${method} failed (${res.status})`,
      res.status,
      isRedirect
    );
  }
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { status: res.status, json };
}

function toLineItem(raw: unknown): LineItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !isSchoologyServiceUrl(r.id)) return null;
  return {
    ...r,
    id: r.id,
    label: typeof r.label === 'string' ? r.label : '',
    scoreMaximum: typeof r.scoreMaximum === 'number' ? r.scoreMaximum : 0,
  };
}

export async function listLineItems(
  lineitemsUrl: string,
  accessToken: string,
  filter: { resourceId?: string; resourceLinkId?: string; tag?: string } = {}
): Promise<LineItem[]> {
  const url = new URL(lineitemsUrl);
  if (filter.resourceId) url.searchParams.set('resource_id', filter.resourceId);
  if (filter.resourceLinkId) {
    url.searchParams.set('resource_link_id', filter.resourceLinkId);
  }
  if (filter.tag) url.searchParams.set('tag', filter.tag);
  const { json } = await agsFetch('GET', url.toString(), accessToken, {
    accept: LINEITEM_CONTAINER_TYPE,
  });
  if (!Array.isArray(json)) return [];
  return json.map(toLineItem).filter((li): li is LineItem => li !== null);
}

export interface NewLineItem {
  label: string;
  resourceId: string;
  scoreMaximum: number;
}

export async function createLineItem(
  lineitemsUrl: string,
  accessToken: string,
  item: NewLineItem
): Promise<LineItem> {
  const { json } = await agsFetch('POST', lineitemsUrl, accessToken, {
    accept: LINEITEM_TYPE,
    body: {
      label: item.label,
      resourceId: item.resourceId,
      tag: TOOL_COLUMN_TAG,
      scoreMaximum: item.scoreMaximum,
    },
  });
  const created = toLineItem(json);
  if (!created) {
    throw new AgsRequestError('AGS create returned no line item.', 0, false);
  }
  return created;
}

export async function getLineItem(
  lineitemUrl: string,
  accessToken: string
): Promise<LineItem | null> {
  try {
    const { json } = await agsFetch('GET', lineitemUrl, accessToken, {
      accept: LINEITEM_TYPE,
    });
    return toLineItem(json);
  } catch (err) {
    if (err instanceof AgsRequestError && err.status === 404) return null;
    throw err;
  }
}

export async function updateLineItemMaximum(
  lineitemUrl: string,
  accessToken: string,
  scoreMaximum: number
): Promise<'updated' | 'unchanged' | 'not-found'> {
  const current = await getLineItem(lineitemUrl, accessToken);
  if (!current) return 'not-found';
  if (current.scoreMaximum === scoreMaximum) return 'unchanged';
  try {
    await agsFetch('PUT', lineitemUrl, accessToken, {
      accept: LINEITEM_TYPE,
      body: { ...current, id: lineitemUrl, scoreMaximum },
    });
  } catch (err) {
    if (err instanceof AgsRequestError && err.status === 404) {
      return 'not-found';
    }
    throw err;
  }
  return 'updated';
}

export async function deleteLineItem(
  lineitemUrl: string,
  accessToken: string
): Promise<'deleted' | 'not-found'> {
  try {
    await agsFetch('DELETE', lineitemUrl, accessToken);
  } catch (err) {
    if (err instanceof AgsRequestError && err.status === 404) {
      return 'not-found';
    }
    throw err;
  }
  return 'deleted';
}
