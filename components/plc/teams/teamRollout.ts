import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { TEAM_TYPE_DEFAULTS_SETTINGS_DOC } from '@/config/teamTypePresets';
import type {
  Plc,
  PlcGroupType,
  PlcTeamLayout,
  TeamTypeDefaults,
} from '@/types';
import {
  normalizeTeamTypeDefaults,
  resolveTeamLayout,
  toStoredTeamLayout,
} from '@/utils/teamLayout';

export function districtDefaultLayout(
  plc: Pick<Plc, 'groupType'>,
  adminDefaults: TeamTypeDefaults | null
): PlcTeamLayout {
  const bare = { groupType: plc.groupType } as Plc;
  return toStoredTeamLayout(resolveTeamLayout(bare, adminDefaults));
}

export function newTeamLayout(
  groupType: PlcGroupType,
  adminDefaults: TeamTypeDefaults | null
): PlcTeamLayout {
  return districtDefaultLayout({ groupType }, adminDefaults);
}

export async function fetchTeamTypeDefaults(): Promise<TeamTypeDefaults | null> {
  const snap = await getDoc(
    doc(db, 'admin_settings', TEAM_TYPE_DEFAULTS_SETTINGS_DOC)
  );
  return snap.exists() ? normalizeTeamTypeDefaults(snap.data()) : null;
}

export async function layoutForNewTeam(
  groupType: PlcGroupType,
  fetchDefaults: () => Promise<TeamTypeDefaults | null> = fetchTeamTypeDefaults
): Promise<PlcTeamLayout | undefined> {
  try {
    return newTeamLayout(groupType, await fetchDefaults());
  } catch {
    return undefined;
  }
}
