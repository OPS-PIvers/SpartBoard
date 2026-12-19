import { describe, expect, it, vi } from 'vitest';
import {
  ClassLinkSourceUnavailable,
  createClassLinkCredsResolver,
  parseOrgClassLinkConfig,
  type ClassLinkCredsResolverDeps,
  type OrgClassLinkConfig,
} from './classlinkCredentials';

const DEFAULT = {
  classlinkClientId: 'orono-id',
  classlinkClientSecret: 'orono-secret',
  tenantUrl: 'https://orono.oneroster.example',
};

const DEFAULT_RESOLVED = { ...DEFAULT, sourceOrgId: 'orono' };

const other: OrgClassLinkConfig = {
  orgId: 'other',
  enabled: true,
  tenantUrl: 'https://other-mn-v2.oneroster.com',
  clientId: 'other-id',
  clientSecretName: 'CLASSLINK_ORG_OTHER',
};

function harness(
  configs: Map<string, OrgClassLinkConfig | null>,
  overrides: Partial<ClassLinkCredsResolverDeps> = {}
) {
  const deps = {
    defaultCreds: vi.fn(() => DEFAULT),
    loadConfigs: vi.fn(() => Promise.resolve(configs)),
    orgIdsForDomain: vi.fn((d: string) =>
      Promise.resolve(
        d === '@orono.k12.mn.us'
          ? ['orono']
          : d === '@other.org'
            ? ['other']
            : d === '@shared.org'
              ? ['orono', 'other']
              : []
      )
    ),
    readSecret: vi.fn((name: string) =>
      Promise.resolve(name === 'CLASSLINK_ORG_OTHER' ? 'other-secret' : null)
    ),
    ...overrides,
  };
  return { deps, resolve: createClassLinkCredsResolver(deps) };
}

describe('createClassLinkCredsResolver', () => {
  it('keeps the default keys and skips every lookup when no org has its own ClassLink', async () => {
    const { deps, resolve } = harness(new Map());
    expect(await resolve('t@orono.k12.mn.us')).toEqual(DEFAULT_RESOLVED);
    expect(await resolve('t@other.org')).toEqual(DEFAULT_RESOLVED);
    expect(deps.orgIdsForDomain).not.toHaveBeenCalled();
    expect(deps.readSecret).not.toHaveBeenCalled();
    expect(deps.loadConfigs).toHaveBeenCalledTimes(1);
  });

  it('keeps the default keys for Orono when another district has its own', async () => {
    const { deps, resolve } = harness(new Map([['other', other]]));
    expect(await resolve('t@orono.k12.mn.us')).toEqual(DEFAULT_RESOLVED);
    expect(deps.readSecret).not.toHaveBeenCalled();
  });

  it("uses a district's own keys for its teachers", async () => {
    const { deps, resolve } = harness(new Map([['other', other]]));
    expect(await resolve('a@other.org')).toEqual({
      classlinkClientId: 'other-id',
      classlinkClientSecret: 'other-secret',
      tenantUrl: 'https://other-mn-v2.oneroster.com',
      sourceOrgId: 'other',
    });
    await resolve('b@OTHER.org');
    expect(deps.readSecret).toHaveBeenCalledTimes(1);
    expect(deps.orgIdsForDomain).toHaveBeenCalledTimes(1);
  });

  it('refuses an unknown, malformed or shared domain once any district has its own keys', async () => {
    const { resolve } = harness(new Map([['other', other]]));
    await expect(resolve('t@nowhere.org')).rejects.toMatchObject({
      reason: 'no-org',
    });
    await expect(resolve('not-an-email')).rejects.toMatchObject({
      reason: 'no-org',
    });
    await expect(resolve('t@shared.org')).rejects.toMatchObject({
      reason: 'ambiguous-domain',
    });
  });

  it('never falls back to the default keys for a district that is switched off', async () => {
    const { resolve } = harness(
      new Map([['other', { ...other, enabled: false }]])
    );
    await expect(resolve('a@other.org')).rejects.toBeInstanceOf(
      ClassLinkSourceUnavailable
    );
  });

  it('never falls back for a district with a broken config or a missing secret', async () => {
    const broken = harness(new Map([['other', null]]));
    await expect(broken.resolve('a@other.org')).rejects.toMatchObject({
      reason: 'invalid-config',
    });
    const missing = harness(new Map([['other', other]]), {
      readSecret: () => Promise.resolve(null),
    });
    await expect(missing.resolve('a@other.org')).rejects.toMatchObject({
      reason: 'secret-missing',
    });
  });

  it('retries a transient secret read instead of caching the failure', async () => {
    const readSecret = vi
      .fn<(name: string) => Promise<string | null>>()
      .mockRejectedValueOnce(new Error('503'))
      .mockResolvedValue('other-secret');
    const { resolve } = harness(new Map([['other', other]]), { readSecret });
    await expect(resolve('a@other.org')).rejects.toThrow('503');
    expect((await resolve('a@other.org')).classlinkClientSecret).toBe(
      'other-secret'
    );
  });

  it('retries a failed config load', async () => {
    const loadConfigs = vi
      .fn<() => Promise<Map<string, OrgClassLinkConfig | null>>>()
      .mockRejectedValueOnce(new Error('firestore down'))
      .mockResolvedValue(new Map());
    const { resolve } = harness(new Map(), { loadConfigs });
    await expect(resolve('t@orono.k12.mn.us')).rejects.toThrow('firestore');
    expect(await resolve('t@orono.k12.mn.us')).toEqual(DEFAULT_RESOLVED);
  });
});

describe('resolved source district', () => {
  it("tags a district without its own keys as Orono's ClassLink, whose uids are unchanged", async () => {
    const { resolve } = harness(new Map([['other', other]]));
    await expect(resolve('t@orono.k12.mn.us')).resolves.toMatchObject({
      sourceOrgId: 'orono',
    });
    const none = harness(new Map());
    await expect(none.resolve('a@other.org')).resolves.toMatchObject({
      sourceOrgId: 'orono',
    });
  });
});

describe('parseOrgClassLinkConfig', () => {
  const good = {
    tenantUrl: 'https://other-mn-v2.oneroster.com/',
    clientId: ' other-id ',
    clientSecretName: 'CLASSLINK_ORG_OTHER',
  };

  it('accepts a complete config and trims it', () => {
    expect(parseOrgClassLinkConfig('other', good)).toEqual({
      orgId: 'other',
      enabled: true,
      tenantUrl: 'https://other-mn-v2.oneroster.com',
      clientId: 'other-id',
      clientSecretName: 'CLASSLINK_ORG_OTHER',
    });
  });

  it('refuses a district id with a colon, which student uids cannot carry', () => {
    expect(
      parseOrgClassLinkConfig('a:b', {
        ...good,
        clientSecretName: 'CLASSLINK_ORG_A_B',
      })
    ).toBeNull();
  });

  it('reads enabled: false', () => {
    expect(
      parseOrgClassLinkConfig('other', { ...good, enabled: false })?.enabled
    ).toBe(false);
  });

  it.each([
    ['http tenant', { tenantUrl: 'http://other-mn-v2.oneroster.com' }],
    [
      'tenant with credentials',
      { tenantUrl: 'https://u:p@other-mn-v2.oneroster.com' },
    ],
    [
      'tenant with a query',
      { tenantUrl: 'https://other-mn-v2.oneroster.com/?x=1' },
    ],
    [
      'tenant with a port',
      { tenantUrl: 'https://other-mn-v2.oneroster.com:8443' },
    ],
    ['a non-ClassLink host', { tenantUrl: 'https://evil.example' }],
    ['a look-alike host', { tenantUrl: 'https://oneroster.com.evil.example' }],
    ['an IP host', { tenantUrl: 'https://10.0.0.1' }],
    ['not a url', { tenantUrl: 'other.example' }],
    ["another district's secret", { clientSecretName: 'CLASSLINK_ORG_ORONO' }],
    ['missing client id', { clientId: '' }],
    [
      'a secret outside the ClassLink prefix',
      { clientSecretName: 'STUDENT_PSEUDONYM_HMAC_SECRET' },
    ],
    [
      'the default ClassLink secret',
      { clientSecretName: 'CLASSLINK_CLIENT_SECRET' },
    ],
    ['a secret path', { clientSecretName: 'CLASSLINK_ORG_X/versions/1' }],
  ])('rejects %s', (_label, patch) => {
    expect(parseOrgClassLinkConfig('other', { ...good, ...patch })).toBeNull();
  });
});
