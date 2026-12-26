import { useOrgCollection } from '@/hooks/useOrgCollection';
import { isAuthBypass } from '@/config/firebase';
import { callOrgAdmin } from '@/utils/orgAdminClient';
import { devOrgFixture } from '@/utils/devOrgFixture';
import { useAuth } from '@/context/useAuth';
import type {
  AuthMethod,
  DomainRecord,
  DomainRole,
} from '@/types/organization';
import { slugOrFallback } from '@/utils/slug';

export const useOrgDomains = (orgId: string | null) => {
  const { user } = useAuth();
  const shouldSubscribe = !isAuthBypass && Boolean(user) && Boolean(orgId);
  const {
    items: domains,
    error,
    loading,
  } = useOrgCollection<DomainRecord>(
    orgId,
    'domains',
    shouldSubscribe,
    'useOrgDomains'
  );

  const addDomain = async (domain: Partial<DomainRecord>): Promise<void> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    if (!domain.domain) {
      throw new Error('Domain is required.');
    }
    const id = domain.id ?? slugOrFallback(domain.domain, 'domain');
    const record: DomainRecord = {
      id,
      orgId,
      domain: domain.domain,
      authMethod: (domain.authMethod as AuthMethod) ?? 'google',
      ...(domain.samlMetadataUrl
        ? { samlMetadataUrl: domain.samlMetadataUrl }
        : {}),
      status: 'pending',
      role: (domain.role as DomainRole) ?? 'staff',
      users: 0,
      addedAt: new Date().toISOString(),
    };
    await callOrgAdmin({ action: 'addDomain', orgId, record: { ...record } });
  };

  const removeDomain = async (id: string): Promise<void> => {
    if (!orgId) {
      throw new Error('No organization selected.');
    }
    await callOrgAdmin({ action: 'removeDomain', orgId, id });
  };

  const fixture = devOrgFixture(orgId);
  return {
    domains: fixture?.domains ?? domains,
    loading: fixture ? false : loading,
    error,
    addDomain,
    removeDomain,
  };
};
