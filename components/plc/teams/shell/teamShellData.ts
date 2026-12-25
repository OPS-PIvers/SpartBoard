import { personName } from '@/utils/personName';
import type { TFunction } from 'i18next';
import type { PlcMember, PlcRole } from '@/types';
import type { PlcPresenceEntry } from '@/context/usePlcContext';
import type { HomeAvatarPerson } from '@/components/plc/home/HomeAvatarCluster';
import type { TeamMemberRow } from './TeamHeaderPanels';

const ROLE_ORDER: Record<PlcRole, number> = {
  lead: 0,
  coLead: 1,
  member: 2,
  viewer: 3,
};

export function memberName(m: PlcMember): string {
  return personName(m) || m.uid;
}

export function roleLabel(t: TFunction, role: PlcRole): string {
  switch (role) {
    case 'lead':
      return t('plcDashboard.members.roles.lead', { defaultValue: 'Lead' });
    case 'coLead':
      return t('plcDashboard.members.roles.coLead', {
        defaultValue: 'Co-lead',
      });
    case 'viewer':
      return t('plcDashboard.members.roles.viewer', {
        defaultValue: 'Viewer',
      });
    default:
      return t('plcDashboard.members.roles.member', {
        defaultValue: 'Member',
      });
  }
}

export function selectMemberRows(
  t: TFunction,
  members: readonly PlcMember[],
  here: readonly PlcPresenceEntry[]
): TeamMemberRow[] {
  const online = new Set(here.map((p) => p.uid));
  return [...members]
    .sort(
      (a, b) =>
        ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
        memberName(a).localeCompare(memberName(b))
    )
    .map((m) => ({
      id: m.uid,
      name: memberName(m),
      roleLabel: roleLabel(t, m.role),
      online: online.has(m.uid),
    }));
}

export function selectAvatarPeople(
  t: TFunction,
  rows: readonly TeamMemberRow[]
): HomeAvatarPerson[] {
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    online: r.online,
    title: r.online
      ? t('teams.members.nameHereNow', {
          name: r.name,
          defaultValue: '{{name}}, here now',
        })
      : r.name,
  }));
}

const dateFmt = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});

export function formatShortDate(ms: number): string {
  return dateFmt.format(ms);
}
