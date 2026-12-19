import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { callOrgAdmin } from '@/utils/orgAdminClient';
import { useAuth } from '@/context/useAuth';
import type { OrgRecord } from '@/types/organization';
import { slugOrFallback } from '@/utils/slug';
import { isSuperAdminActor } from '@/utils/superAdmin';

export const useOrganizations = () => {
  const { user, roleId, orgId } = useAuth();
  const [organizations, setOrganizations] = useState<OrgRecord[]>([]);
  const [error, setError] = useState<Error | null>(null);

  const isSuperAdmin = isSuperAdminActor(user?.email, roleId, orgId);

  const shouldSubscribe = !isAuthBypass && Boolean(user) && isSuperAdmin;
  const [loading, setLoading] = useState<boolean>(shouldSubscribe);

  const [prevShouldSubscribe, setPrevShouldSubscribe] =
    useState(shouldSubscribe);
  if (shouldSubscribe !== prevShouldSubscribe) {
    setPrevShouldSubscribe(shouldSubscribe);
    setLoading(shouldSubscribe);
    if (!shouldSubscribe) {
      setOrganizations([]);
      setError(null);
    }
  }

  useEffect(() => {
    if (!shouldSubscribe) return;

    const unsub = onSnapshot(
      collection(db, 'organizations'),
      (snapshot) => {
        const orgs: OrgRecord[] = snapshot.docs.map(
          (d) => ({ id: d.id, ...d.data() }) as OrgRecord
        );
        setOrganizations(orgs);
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error('[useOrganizations] snapshot error:', err);
        setError(err);
        setLoading(false);
      }
    );
    return unsub;
  }, [shouldSubscribe]);

  const createOrg = async (partial: Partial<OrgRecord>): Promise<void> => {
    const name = partial.name?.trim();
    if (!name) {
      throw new Error('Organization name is required.');
    }
    const id = partial.id ?? slugOrFallback(name, 'org');
    const record = {
      id,
      name,
      shortName: partial.shortName ?? name,
      shortCode: partial.shortCode ?? name.slice(0, 4).toUpperCase(),
      state: partial.state ?? '',
      plan: partial.plan ?? 'basic',
      aiEnabled: partial.aiEnabled ?? false,
      primaryAdminEmail: partial.primaryAdminEmail ?? '',
      createdAt: new Date().toISOString(),
      users: 0,
      buildings: 0,
      status: partial.status ?? 'trial',
      seedColor: partial.seedColor ?? 'bg-indigo-600',
      ...(partial.supportUrl ? { supportUrl: partial.supportUrl } : {}),
    };
    await callOrgAdmin({ action: 'createOrg', record });
  };

  const archiveOrg = async (orgId: string): Promise<void> => {
    if (!orgId) {
      throw new Error('Organization id is required.');
    }
    await callOrgAdmin({
      action: 'updateOrg',
      orgId,
      patch: { status: 'archived' },
    });
  };

  return {
    organizations,
    loading,
    error,
    createOrg,
    archiveOrg,
  };
};
