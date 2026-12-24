import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  fetchCompleteNrpsMembers,
  fetchNrpsMembers,
  parseNextLink,
  nrpsNet,
} from './nrps';

beforeEach(() => {
  vi.restoreAllMocks();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('nrpsNet.fetchMembershipPage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('requests manual redirect handling on the membership GET (SSRF guard)', async () => {
    const fetchMock = vi.fn<
      (url: string | URL, init?: unknown) => Promise<Response>
    >(() =>
      Promise.resolve(
        new Response(JSON.stringify({ members: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await nrpsNet.fetchMembershipPage('https://lms/m', 'tok');

    const init = fetchMock.mock.calls[0][1] as { redirect?: string };
    expect(init.redirect).toBe('manual');
  });

  it('marks the result isRedirect when the response is an opaque redirect', async () => {
    const opaqueRedirect = new Response(null, { status: 200 });
    Object.defineProperty(opaqueRedirect, 'type', {
      value: 'opaqueredirect',
    });
    Object.defineProperty(opaqueRedirect, 'status', { value: 0 });
    Object.defineProperty(opaqueRedirect, 'ok', { value: false });
    const drainSpy = vi.spyOn(opaqueRedirect, 'text');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(opaqueRedirect))
    );

    const result = await nrpsNet.fetchMembershipPage('https://lms/m', 'tok');
    expect(result).toMatchObject({ ok: false, isRedirect: true });
    expect(drainSpy).toHaveBeenCalled();
  });
});

describe('parseNextLink', () => {
  it('extracts the rel="next" target', () => {
    expect(parseNextLink('<https://lms/memberships?page=2>; rel="next"')).toBe(
      'https://lms/memberships?page=2'
    );
  });

  it('ignores other rels and returns the next among many', () => {
    const header =
      '<https://lms/m?page=1>; rel="first", <https://lms/m?page=3>; rel="next", <https://lms/m?page=9>; rel="last"';
    expect(parseNextLink(header)).toBe('https://lms/m?page=3');
  });

  it('keeps commas inside the next URL and reads multi-value rel', () => {
    expect(
      parseNextLink(
        '<https://lms/m?ids=1,2&page=2>; rel="next", <https://lms/m>; rel="first"'
      )
    ).toBe('https://lms/m?ids=1,2&page=2');
    expect(parseNextLink('<https://lms/m?page=2>; rel="next last"')).toBe(
      'https://lms/m?page=2'
    );
  });

  it('returns null when no next link / empty / null', () => {
    expect(parseNextLink('<https://lms/m>; rel="first"')).toBeNull();
    expect(parseNextLink('')).toBeNull();
    expect(parseNextLink(null)).toBeNull();
  });
});

describe('fetchNrpsMembers', () => {
  it('maps structured given/family names and the LTI sub', async () => {
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: true,
      status: 200,
      members: [
        {
          user_id: 'sub-1',
          given_name: 'Ada',
          family_name: 'Lovelace',
          name: 'Ada Lovelace',
          roles: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'],
          status: 'Active',
        },
      ],
      nextUrl: null,
      isRedirect: false,
    });

    const members = await fetchNrpsMembers('https://lms/m', 'tok');
    expect(members).toEqual([
      {
        userId: 'sub-1',
        givenName: 'Ada',
        familyName: 'Lovelace',
        email: '',
        roles: ['http://purl.imsglobal.org/vocab/lis/v2/membership#Learner'],
        status: 'Active',
      },
    ]);
  });

  it('surfaces the platform email lowercased (for transient overlap matching), and "" when absent', async () => {
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: true,
      status: 200,
      members: [
        {
          user_id: 'sub-e',
          given_name: 'Ada',
          family_name: 'Lovelace',
          email: 'Ada.Lovelace@School.EDU',
        },
        { user_id: 'sub-noemail', given_name: 'No', family_name: 'Email' },
      ],
      nextUrl: null,
      isRedirect: false,
    });

    const members = await fetchNrpsMembers('https://lms/m', 'tok');
    expect(members[0].email).toBe('ada.lovelace@school.edu');
    expect(members[1].email).toBe('');
  });

  it('falls back to the composite name when given/family are absent', async () => {
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: true,
      status: 200,
      members: [{ user_id: 'sub-2', name: 'Grace Hopper' }],
      nextUrl: null,
      isRedirect: false,
    });

    const members = await fetchNrpsMembers('https://lms/m', 'tok');
    expect(members[0]).toMatchObject({
      userId: 'sub-2',
      givenName: 'Grace Hopper',
      familyName: '',
    });
  });

  it('skips members with no user_id (cannot map to a response doc)', async () => {
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: true,
      status: 200,
      members: [
        { given_name: 'No', family_name: 'Id' },
        { user_id: 'sub-3', given_name: 'Has', family_name: 'Id' },
      ],
      nextUrl: null,
      isRedirect: false,
    });

    const members = await fetchNrpsMembers('https://lms/m', 'tok');
    expect(members.map((m) => m.userId)).toEqual(['sub-3']);
  });

  it('follows Link rel=next pagination and concatenates pages', async () => {
    const spy = vi
      .spyOn(nrpsNet, 'fetchMembershipPage')
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        members: [{ user_id: 'a', given_name: 'A', family_name: 'A' }],
        nextUrl: 'https://lms/m?page=2',
        isRedirect: false,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        members: [{ user_id: 'b', given_name: 'B', family_name: 'B' }],
        nextUrl: null,
        isRedirect: false,
      });

    const members = await fetchNrpsMembers('https://lms/m?page=1', 'tok');
    expect(members.map((m) => m.userId)).toEqual(['a', 'b']);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1][0]).toBe('https://lms/m?page=2');
  });

  it('throws when the FIRST page errors (distinguishes no-access from empty)', async () => {
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: false,
      status: 403,
      members: [],
      nextUrl: null,
      isRedirect: false,
    });
    await expect(fetchNrpsMembers('https://lms/m', 'tok')).rejects.toThrow(
      /403/
    );
  });

  it('throws with the redirect-specific message when the FIRST page is a refused redirect', async () => {
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: false,
      status: 0,
      members: [],
      nextUrl: null,
      isRedirect: true,
    });
    await expect(fetchNrpsMembers('https://lms/m', 'tok')).rejects.toThrow(
      /refused a redirect \(SSRF guard\)/
    );
  });

  it('returns the partial roster when a LATER page errors', async () => {
    vi.spyOn(nrpsNet, 'fetchMembershipPage')
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        members: [{ user_id: 'a', given_name: 'A', family_name: 'A' }],
        nextUrl: 'https://lms/m?page=2',
        isRedirect: false,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        members: [],
        nextUrl: null,
        isRedirect: false,
      });

    const members = await fetchNrpsMembers('https://lms/m', 'tok');
    expect(members.map((m) => m.userId)).toEqual(['a']);
  });

  it('caps pagination at MAX_PAGES so a self-referential next loop terminates', async () => {
    const spy = vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue({
      ok: true,
      status: 200,
      members: [{ user_id: 'x', given_name: 'X', family_name: 'X' }],
      nextUrl: 'https://lms/m?page=next', // always points onward
      isRedirect: false,
    });
    await fetchNrpsMembers('https://lms/m', 'tok');
    expect(spy).toHaveBeenCalledTimes(20);
  });

  it('throws (does not silently truncate) when a LATER page is a refused redirect', async () => {
    vi.spyOn(nrpsNet, 'fetchMembershipPage')
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        members: [{ user_id: 'a', given_name: 'A', family_name: 'A' }],
        nextUrl: 'https://lms/m?page=2',
        isRedirect: false,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 0,
        members: [],
        nextUrl: null,
        isRedirect: true,
      });

    await expect(fetchNrpsMembers('https://lms/m', 'tok')).rejects.toThrow(
      /redirect/i
    );
  });
});

describe('fetchNrpsMembers next-link handling', () => {
  const page = (userId: string, nextUrl: string | null) => ({
    ok: true,
    status: 200,
    members: [{ user_id: userId, given_name: userId }],
    nextUrl,
    isRedirect: false,
  });

  it('resolves a relative rel="next" against the current page', async () => {
    const spy = vi
      .spyOn(nrpsNet, 'fetchMembershipPage')
      .mockResolvedValueOnce(page('a', '/ctx/memberships?page=2'))
      .mockResolvedValueOnce(page('b', null));
    const members = await fetchNrpsMembers('https://lms.example/ctx/m', 'tok');
    expect(members.map((m) => m.userId)).toEqual(['a', 'b']);
    expect(spy.mock.calls[1][0]).toBe(
      'https://lms.example/ctx/memberships?page=2'
    );
  });

  it('never sends the bearer token to a cross-origin next link', async () => {
    const spy = vi
      .spyOn(nrpsNet, 'fetchMembershipPage')
      .mockResolvedValueOnce(page('a', 'https://evil.example/steal'))
      .mockResolvedValueOnce(page('b', null));
    await expect(
      fetchNrpsMembers('https://lms.example/ctx/m', 'tok')
    ).rejects.toThrow(/different origin/);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('fetchCompleteNrpsMembers', () => {
  const page = (nextUrl: string | null, ok = true) => ({
    ok,
    status: ok ? 200 : 500,
    members: ok ? [{ user_id: 'a', given_name: 'A', family_name: 'A' }] : [],
    nextUrl,
    isRedirect: false,
  });

  it('returns every page of a roster that ends', async () => {
    vi.spyOn(nrpsNet, 'fetchMembershipPage')
      .mockResolvedValueOnce(page('https://lms/m?page=2'))
      .mockResolvedValueOnce(page(null));
    const members = await fetchCompleteNrpsMembers('https://lms/m', 'tok');
    expect(members).toHaveLength(2);
  });

  it('rejects a roster whose later page failed', async () => {
    vi.spyOn(nrpsNet, 'fetchMembershipPage')
      .mockResolvedValueOnce(page('https://lms/m?page=2'))
      .mockResolvedValueOnce(page(null, false));
    await expect(
      fetchCompleteNrpsMembers('https://lms/m', 'tok')
    ).rejects.toThrow(/cut short/);
  });

  it('rejects a roster that hit the page cap', async () => {
    vi.spyOn(nrpsNet, 'fetchMembershipPage').mockResolvedValue(
      page('https://lms/m?page=next')
    );
    await expect(
      fetchCompleteNrpsMembers('https://lms/m', 'tok')
    ).rejects.toThrow(/cut short/);
  });
});
