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

const other: OrgClassLinkConfig = {
  orgId: 'other',
  enabled: true,
  tenantUrl: 'https://other.oneroster.example',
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
    orgIdForDomain: vi.fn((d: string) =>
      Promise.resolve(
        d === '@orono.k12.mn.us' ? 'orono' : d === '@other.org' ? 'other' : null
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
    expect(await resolve('t@orono.k12.mn.us')).toBe(DEFAULT);
    expect(await resolve('t@other.org')).toBe(DEFAULT);
    expect(deps.orgIdForDomain).not.toHaveBeenCalled();
    expect(deps.readSecret).not.toHaveBeenCalled();
    expect(deps.loadConfigs).toHaveBeenCalledTimes(1);
  });

  it('keeps the default keys for Orono when another district has its own', async () => {
    const { deps, resolve } = harness(new Map([['other', other]]));
    expect(await resolve('t@orono.k12.mn.us')).toBe(DEFAULT);
    expect(deps.readSecret).not.toHaveBeenCalled();
  });

  it("uses a district's own keys for its teachers", async () => {
    const { deps, resolve } = harness(new Map([['other', other]]));
    expect(await resolve('a@other.org')).toEqual({
      classlinkClientId: 'other-id',
      classlinkClientSecret: 'other-secret',
      tenantUrl: 'https://other.oneroster.example',
    });
    await resolve('b@OTHER.org');
    expect(deps.readSecret).toHaveBeenCalledTimes(1);
    expect(deps.orgIdForDomain).toHaveBeenCalledTimes(1);
  });

  it('keeps the default keys for an unknown or malformed domain', async () => {
    const { resolve } = harness(new Map([['other', other]]));
    expect(await resolve('t@nowhere.org')).toBe(DEFAULT);
    expect(await resolve('not-an-email')).toBe(DEFAULT);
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
    expect(await resolve('t@orono.k12.mn.us')).toBe(DEFAULT);
  });
});

describe('parseOrgClassLinkConfig', () => {
  const good = {
    tenantUrl: 'https://other.oneroster.example/',
    clientId: ' other-id ',
    clientSecretName: 'CLASSLINK_ORG_OTHER',
  };

  it('accepts a complete config and trims it', () => {
    expect(parseOrgClassLinkConfig('other', good)).toEqual({
      orgId: 'other',
      enabled: true,
      tenantUrl: 'https://other.oneroster.example',
      clientId: 'other-id',
      clientSecretName: 'CLASSLINK_ORG_OTHER',
    });
  });

  it('reads enabled: false', () => {
    expect(
      parseOrgClassLinkConfig('other', { ...good, enabled: false })?.enabled
    ).toBe(false);
  });

  it.each([
    ['http tenant', { tenantUrl: 'http://other.example' }],
    ['tenant with credentials', { tenantUrl: 'https://u:p@other.example' }],
    ['tenant with a query', { tenantUrl: 'https://other.example/?x=1' }],
    ['not a url', { tenantUrl: 'other.example' }],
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
