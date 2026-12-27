import type { ClassRoster, MiniAppSession, PeriodAccess } from '@/types';
import { sameClassId } from '@/utils/districtClassMatch';
import { periodKeyForRoster } from '@/utils/periodPlan';

export const resolvableClass = (key: string): boolean =>
  !!key &&
  !key.startsWith('roster:') &&
  !key.startsWith('schoology:') &&
  !key.startsWith('classroom:');

export function miniAppClasses(
  session: Pick<MiniAppSession, 'classIds' | 'rosterIds'>,
  rosters: readonly ClassRoster[],
  periodAccess: Record<string, PeriodAccess> | null | undefined,
  orgId: string | null | undefined
): { key: string; label: string }[] {
  if (periodAccess)
    return Object.entries(periodAccess).map(([key, a]) => ({
      key,
      label: a.label,
    }));
  const classKey = (roster: ClassRoster): string => {
    const key = periodKeyForRoster(roster);
    return session.classIds?.find((id) => sameClassId(id, key, orgId)) ?? key;
  };
  return rosters
    .filter((r) => session.rosterIds?.includes(r.id))
    .map((r) => ({ key: classKey(r), label: r.name }))
    .filter(
      (c, i, all) =>
        resolvableClass(c.key) &&
        all.findIndex((o) => o.key === c.key || o.label === c.label) === i
    )
    .sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true })
    );
}
