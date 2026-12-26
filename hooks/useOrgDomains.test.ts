import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { useOrgDomains } from './useOrgDomains';
import { useAuth } from '@/context/useAuth';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { callOrgAdmin } from '@/utils/orgAdminClient';
import type { DomainRecord } from '@/types/organization';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  deleteDoc: vi.fn(),
  doc: vi.fn(),
  onSnapshot: vi.fn(),
  setDoc: vi.fn(),
}));

vi.mock('@/utils/orgAdminClient', () => ({
  callOrgAdmin: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: false,
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn(),
}));

const mockDomain: DomainRecord = {
  id: 'orono.k12.mn.us',
  orgId: 'orono',
  domain: '@orono.k12.mn.us',
  authMethod: 'google',
  status: 'verified',
  role: 'primary',
  users: 12,
  addedAt: '2026-01-01',
};

describe('useOrgDomains', () => {
  const mockUseAuth = useAuth as Mock;
  const mockCollection = collection as Mock;
  const mockOnSnapshot = onSnapshot as Mock;
  const mockDoc = doc as Mock;
  const mockCall = callOrgAdmin as Mock;

  beforeEach(() => {
    vi.clearAllMocks();
    mockCollection.mockReturnValue('domains-ref');
    mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    mockCall.mockResolvedValue(undefined);
  });

  it('skips subscription when orgId is null', () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'u' } });
    const { result } = renderHook(() => useOrgDomains(null));
    expect(mockOnSnapshot).not.toHaveBeenCalled();
    expect(result.current.domains).toEqual([]);
  });

  it('hydrates domains from snapshot', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'u' } });
    mockOnSnapshot.mockImplementation(
      (
        _ref: unknown,
        onNext: (snap: {
          docs: { id: string; data: () => DomainRecord }[];
        }) => void
      ) => {
        queueMicrotask(() =>
          onNext({
            docs: [{ id: 'orono.k12.mn.us', data: () => mockDomain }],
          })
        );
        return () => undefined;
      }
    );

    const { result } = renderHook(() => useOrgDomains('orono'));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.domains).toHaveLength(1);
    });
  });

  it('clears stale domains when switching between two foreign orgs', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'super-admin' } });
    const orgADomain: DomainRecord = { ...mockDomain, id: 'org-a-only' };
    const orgBDomain: DomainRecord = { ...mockDomain, id: 'org-b-only' };
    const byOrg: Record<string, DomainRecord> = {
      'org-a': orgADomain,
      'org-b': orgBDomain,
    };
    mockCollection.mockImplementation(
      (_db: unknown, _orgs: string, orgId: string) => orgId
    );
    mockOnSnapshot.mockImplementation(
      (
        ref: string,
        onNext: (snap: {
          docs: { id: string; data: () => DomainRecord }[];
        }) => void
      ) => {
        const domain = byOrg[ref];
        queueMicrotask(() =>
          onNext({ docs: [{ id: domain.id, data: () => domain }] })
        );
        return () => undefined;
      }
    );

    const { result, rerender } = renderHook(
      ({ orgId }: { orgId: string }) => useOrgDomains(orgId),
      { initialProps: { orgId: 'org-a' } }
    );
    await waitFor(() => {
      expect(result.current.domains).toEqual([orgADomain]);
    });

    rerender({ orgId: 'org-b' });
    expect(result.current.domains).toEqual([]);
    await waitFor(() => {
      expect(result.current.domains).toEqual([orgBDomain]);
    });
  });

  it('addDomain writes a new doc with a derived id', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'u' } });
    mockOnSnapshot.mockReturnValue(() => undefined);

    const { result } = renderHook(() => useOrgDomains('orono'));

    await act(async () => {
      await result.current.addDomain({
        domain: '@hs.orono.k12.mn.us',
        authMethod: 'google',
        role: 'student',
      });
    });

    expect(mockCall).toHaveBeenCalledTimes(1);
    const [req] = mockCall.mock.calls[0] as [
      { action: string; orgId: string; record: unknown },
    ];
    expect(req.action).toBe('addDomain');
    expect(req.orgId).toBe('orono');
    expect(req.record).toMatchObject({
      id: 'hs-orono-k12-mn-us',
      orgId: 'orono',
      domain: '@hs.orono.k12.mn.us',
      authMethod: 'google',
      role: 'student',
      status: 'pending',
      users: 0,
    });
  });

  it('addDomain keeps the SAML metadata URL', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'u' } });
    mockOnSnapshot.mockReturnValue(() => undefined);
    const { result } = renderHook(() => useOrgDomains('orono'));
    await act(async () => {
      await result.current.addDomain({
        domain: '@x.edu',
        authMethod: 'saml',
        samlMetadataUrl: 'https://idp.example.org/meta.xml',
      });
    });
    const [req] = mockCall.mock.calls[0] as [{ record: unknown }];
    expect(req.record).toMatchObject({
      samlMetadataUrl: 'https://idp.example.org/meta.xml',
    });
  });

  it('addDomain rejects when domain is missing', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'u' } });
    mockOnSnapshot.mockReturnValue(() => undefined);

    const { result } = renderHook(() => useOrgDomains('orono'));

    await expect(result.current.addDomain({})).rejects.toThrow(
      /Domain is required/
    );
  });

  it('removeDomain deletes the doc', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'u' } });
    mockOnSnapshot.mockReturnValue(() => undefined);

    const { result } = renderHook(() => useOrgDomains('orono'));

    await act(async () => {
      await result.current.removeDomain('orono.k12.mn.us');
    });

    expect(mockCall).toHaveBeenCalledWith({
      action: 'removeDomain',
      orgId: 'orono',
      id: 'orono.k12.mn.us',
    });
  });

  it('writes reject when orgId is null', async () => {
    mockUseAuth.mockReturnValue({ user: null });
    const { result } = renderHook(() => useOrgDomains(null));
    await expect(
      result.current.addDomain({ domain: '@x.com' })
    ).rejects.toThrow(/No organization/);
    await expect(result.current.removeDomain('x')).rejects.toThrow(
      /No organization/
    );
  });
});
