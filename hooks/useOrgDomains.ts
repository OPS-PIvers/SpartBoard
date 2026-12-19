import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { callOrgAdmin } from '@/utils/orgAdminClient';
import { devOrgFixture } from '@/utils/devOrgFixture';
import { useAuth } from '@/context/useAuth';
import type {
  AuthMethod,
  DomainRecord,
  DomainRole,
} from '@/types/organization';
import { slugOrFallback } from '@/utils/slug';
import { useOrgSubscriptionReset } from '@/hooks/useOrgSubscriptionReset';

export const useOrgDomains = (orgId: string | null) => {
  const { user } = useAuth();
  const [domains, setDomains] = useState<DomainRecord[]>([]);
  const [error, setError] = useState<Error | null>(null);

  const shouldSubscribe = !isAuthBypass && Boolean(user) && Boolean(orgId);
  const [loading, setLoading] = useState<boolean>(shouldSubscribe);

  useOrgSubscriptionReset(shouldSubscribe, orgId, (shouldClear) => {
    setLoading(shouldSubscribe);
    if (shouldClear) {
      setDomains([]);
      setError(null);
    }
  });

  useEffect(() => {
    if (!shouldSubscribe || !orgId) return;

    const unsub = onSnapshot(
      collection(db, 'organizations', orgId, 'domains'),
      (snapshot) => {
        const items: DomainRecord[] = snapshot.docs.map(
          (d) => ({ id: d.id, ...d.data() }) as DomainRecord
        );
        setDomains(items);
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error(`[useOrgDomains:${orgId}] snapshot error:`, err);
        setError(err);
        setLoading(false);
      }
    );
    return unsub;
  }, [shouldSubscribe, orgId]);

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
