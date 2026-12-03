import { useContext, useEffect, useMemo, useState } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import type { ClassRoster } from '@/types';
import {
  listSupportStaff,
  supportStaffStudentKey,
} from '@/utils/supportStaff/api';
import type { SupportStaffListEntry } from '@/utils/supportStaff/contract';

export interface SupportContact {
  email: string;
  /** Empty when the staff directory has no name for this email. */
  name: string;
}

/** Support staff on each student of a class, keyed by roster student id; only staff the teacher already sees in Support staff. */
export const useRosterSupportContacts = (
  roster: ClassRoster | null,
  enabled: boolean,
  /** Dev harness only: staff and names served without the backend. */
  fixture?: { staff: SupportStaffListEntry[]; names: Record<string, string> }
): ReadonlyMap<string, SupportContact[]> => {
  // Raw context: the editor also renders without an AuthProvider (tests, harnesses).
  const orgId = useContext(AuthContext)?.orgId ?? null;
  const { staff: directory, load } = useStaffDirectory(orgId);
  const [loaded, setLoaded] = useState<{
    rosterId: string;
    staff: SupportStaffListEntry[];
  } | null>(null);
  const rosterId = roster?.id ?? null;
  const active = enabled && rosterId !== null && !fixture;

  useEffect(() => {
    if (!active || !rosterId) return undefined;
    let live = true;
    load();
    listSupportStaff(rosterId).then(
      (staff) => {
        if (live) setLoaded({ rosterId, staff });
      },
      (err: unknown) => {
        console.error('[useRosterSupportContacts] load failed:', err);
      }
    );
    return () => {
      live = false;
    };
  }, [active, rosterId, load]);

  const entries =
    fixture?.staff ?? (loaded?.rosterId === rosterId ? loaded.staff : null);

  return useMemo(() => {
    const out = new Map<string, SupportContact[]>();
    if (!roster || !entries || (!enabled && !fixture)) return out;
    // Same rule as the server: a ClassLink roster wins over a mock test class.
    const isTestClass =
      !(roster.origin === 'classlink' && roster.classlinkClassId) &&
      !!roster.testClassId;
    const names = new Map(
      fixture
        ? Object.entries(fixture.names)
        : directory.map((d) => [d.email, d.name])
    );
    for (const st of roster.students) {
      const key = supportStaffStudentKey(st, isTestClass);
      if (!key) continue;
      const staff = entries
        .filter((e) =>
          e.students.some(
            (s) => s.studentSourcedId === key && s.approval === 'approved'
          )
        )
        .map((e) => ({
          email: e.staffEmail,
          name: names.get(e.staffEmail.toLowerCase()) ?? '',
        }));
      if (staff.length > 0) out.set(st.id, staff);
    }
    return out;
  }, [roster, entries, enabled, fixture, directory]);
};
