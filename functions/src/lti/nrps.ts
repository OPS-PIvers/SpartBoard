import { OPAQUE_REDIRECT_TYPE } from './config';
import { safeErr } from '../safeLog';

const MEMBERSHIP_ACCEPT =
  'application/vnd.ims.lti-nrps.v2.membershipcontainer+json';
const NET_TIMEOUT_MS = 15000;
const MAX_PAGES = 20;

export interface NrpsMember {
  userId: string;
  givenName: string;
  familyName: string;
  email: string;
  roles: string[];
  status: string;
}

interface RawMember {
  user_id?: unknown;
  given_name?: unknown;
  family_name?: unknown;
  name?: unknown;
  email?: unknown;
  roles?: unknown;
  status?: unknown;
}

interface MembershipPage {
  ok: boolean;
  status: number;
  members: RawMember[];
  nextUrl: string | null;
  isRedirect: boolean;
  contextTitle?: string;
}

const asStr = (v: unknown): string =>
  typeof v === 'string' && v.length > 0 ? v : '';

export function parseNextLink(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  for (const m of linkHeader.matchAll(/<([^>]*)>([^<]*)/g)) {
    const rel = /;\s*rel\s*=\s*(?:"([^"]*)"|([^\s;,]+))/i.exec(m[2]);
    const tokens = (rel?.[1] ?? rel?.[2] ?? '').toLowerCase().split(/\s+/);
    if (tokens.includes('next')) return m[1].trim();
  }
  return null;
}

export const nrpsNet = {
  async fetchMembershipPage(
    url: string,
    accessToken: string
  ): Promise<MembershipPage> {
    try {
      const res = await fetch(url, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: MEMBERSHIP_ACCEPT,
        },
        signal: AbortSignal.timeout(NET_TIMEOUT_MS),
        redirect: 'manual',
      });
      if (!res.ok) {
        await res.text().catch(() => '');
        const isRedirect = res.type === OPAQUE_REDIRECT_TYPE;
        console.warn(
          isRedirect
            ? '[nrps] membership fetch refused redirect (SSRF guard)'
            : `[nrps] membership fetch ${res.status}`
        );
        return {
          ok: false,
          status: res.status,
          members: [],
          nextUrl: null,
          isRedirect,
        };
      }
      const body = (await res.json()) as {
        members?: unknown;
        context?: { title?: unknown };
      };
      const members = Array.isArray(body.members)
        ? (body.members as RawMember[])
        : [];
      const nextUrl = parseNextLink(res.headers.get('link'));
      const contextTitle = asStr(body.context?.title);
      return {
        ok: true,
        status: res.status,
        members,
        nextUrl,
        isRedirect: false,
        ...(contextTitle ? { contextTitle } : {}),
      };
    } catch (err) {
      console.warn(
        '[nrps] membership fetch failed (network/timeout):',
        safeErr(err)
      );
      return {
        ok: false,
        status: 0,
        members: [],
        nextUrl: null,
        isRedirect: false,
      };
    }
  },
};

function resolveNextUrl(next: string | null, current: string): string | null {
  if (!next) return null;
  const base = new URL(current);
  const resolved = new URL(next, base);
  if (resolved.origin !== base.origin) {
    throw new Error('NRPS next page is on a different origin (refused)');
  }
  return resolved.toString();
}

export async function fetchNrpsMembers(
  membershipUrl: string,
  accessToken: string
): Promise<NrpsMember[]> {
  return (await fetchNrpsMembership(membershipUrl, accessToken)).members;
}

export async function fetchNrpsMembership(
  membershipUrl: string,
  accessToken: string
): Promise<{
  members: NrpsMember[];
  contextTitle: string | null;
  complete: boolean;
}> {
  const out: NrpsMember[] = [];
  let contextTitle: string | null = null;
  let url: string | null = membershipUrl;
  let page = 0;
  while (url && page < MAX_PAGES) {
    const result: MembershipPage = await nrpsNet.fetchMembershipPage(
      url,
      accessToken
    );
    if (!result.ok) {
      if (page === 0 || result.isRedirect) {
        throw new Error(
          result.isRedirect
            ? 'NRPS membership fetch refused a redirect (SSRF guard)'
            : `NRPS membership fetch failed (status ${result.status})`
        );
      }
      return { members: out, contextTitle, complete: false };
    }
    if (page === 0) contextTitle = result.contextTitle ?? null;
    for (const m of result.members) {
      const userId = asStr(m.user_id);
      if (!userId) continue;
      const given = asStr(m.given_name);
      const family = asStr(m.family_name);
      const full = asStr(m.name);
      const hasStructured = !!(given || family);
      out.push({
        userId,
        givenName: hasStructured ? given : full,
        familyName: hasStructured ? family : '',
        email: asStr(m.email).toLowerCase(),
        roles: Array.isArray(m.roles)
          ? m.roles.filter((r): r is string => typeof r === 'string')
          : [],
        status: asStr(m.status),
      });
    }
    url = resolveNextUrl(result.nextUrl, url);
    page += 1;
  }
  return { members: out, contextTitle, complete: url === null };
}

export async function fetchCompleteNrpsMembers(
  membershipUrl: string,
  accessToken: string
): Promise<NrpsMember[]> {
  const { members, complete } = await fetchNrpsMembership(
    membershipUrl,
    accessToken
  );
  if (!complete) throw new Error('NRPS membership roster was cut short');
  return members;
}
