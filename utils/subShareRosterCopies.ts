import {
  resolveSubShareDriveGrants,
  type RosterGrantingDrive,
} from '@/utils/subShareDriveGrants';
import { SUB_SHARE_NAMES_FOLDER } from '@/utils/subShareNames';
import { logError } from '@/utils/logError';
import type {
  ClassRoster,
  RosterGroup,
  Student,
  SubstituteShareDriveGrant,
  SubstituteShareRoster,
} from '@/types';

export function subShareRosterCopyName(
  shareId: string,
  rosterId: string
): string {
  return `${shareId}-roster-${rosterId}.json`;
}

export function isSubShareRosterCopyName(
  name: string | null,
  shareId: string
): boolean {
  return (
    typeof name === 'string' &&
    name.startsWith(`${shareId}-roster-`) &&
    name.endsWith('.json')
  );
}

export interface SubShareRosterCopyBody {
  version: 2;
  students: Student[];
  groups: RosterGroup[];
}

export function subShareRosterCopyBody(
  roster: ClassRoster
): SubShareRosterCopyBody {
  return {
    version: 2,
    students: roster.students,
    groups: roster.groups ?? [],
  };
}

export interface RosterCopyDrive extends RosterGrantingDrive {
  uploadFile: (
    content: Blob,
    name: string,
    folderPath: string
  ) => Promise<{ id: string }>;
  updateFileContent: (fileId: string, content: Blob) => Promise<void>;
  getFileNameIfExists: (fileId: string) => Promise<string | null>;
}

async function writeOneCopy(
  drive: RosterCopyDrive,
  shareId: string,
  roster: ClassRoster,
  existingFileId: string | undefined
): Promise<string> {
  const name = subShareRosterCopyName(shareId, roster.id);
  const blob = new Blob([JSON.stringify(subShareRosterCopyBody(roster))], {
    type: 'application/json',
  });
  if (existingFileId && existingFileId !== roster.driveFileId) {
    try {
      if ((await drive.getFileNameIfExists(existingFileId)) === name) {
        await drive.updateFileContent(existingFileId, blob);
        return existingFileId;
      }
    } catch (err) {
      logError('writeSubShareRosterCopies.update', err, { shareId });
    }
  }
  const file = await drive.uploadFile(blob, name, SUB_SHARE_NAMES_FOLDER);
  return file.id;
}

async function keptCopyId(
  drive: RosterCopyDrive,
  shareId: string,
  entry: SubstituteShareRoster,
  existing: SubstituteShareRoster | undefined
): Promise<string | null> {
  if (!existing || existing.driveFileId === entry.driveFileId) return null;
  try {
    const name = await drive.getFileNameIfExists(existing.driveFileId);
    return name === subShareRosterCopyName(shareId, entry.id)
      ? existing.driveFileId
      : null;
  } catch (err) {
    logError('writeSubShareRosterCopies.keep', err, { shareId });
    return existing.driveFileId;
  }
}

export interface SubShareRosterCopies {
  sharedRosters: SubstituteShareRoster[];
  driveGrants: SubstituteShareDriveGrant[];
  failedPairs: Array<{ email: string; fileId: string }>;
}

export async function shareSubShareRosterCopies({
  drive,
  shareId,
  shared,
  rosters,
  existing,
  emails,
  scope,
}: {
  drive: RosterCopyDrive | null | undefined;
  shareId: string;
  shared: SubstituteShareRoster[];
  rosters: ClassRoster[];
  existing?: SubstituteShareRoster[];
  emails: string[];
  scope: string;
}): Promise<SubShareRosterCopies> {
  const failedPairs: Array<{ email: string; fileId: string }> = [];
  if (shared.length === 0) {
    return { sharedRosters: [], driveGrants: [], failedPairs };
  }
  const existingById = new Map((existing ?? []).map((r) => [r.id, r]));
  if (!drive) {
    const sharedRosters = shared.map((entry) => ({
      ...entry,
      driveFileId: existingById.get(entry.id)?.driveFileId ?? entry.driveFileId,
    }));
    for (const entry of sharedRosters) {
      for (const email of emails) {
        failedPairs.push({ email, fileId: entry.driveFileId });
      }
    }
    return { sharedRosters, driveGrants: [], failedPairs };
  }

  const rosterById = new Map(rosters.map((r) => [r.id, r]));
  const sharedRosters: SubstituteShareRoster[] = [];
  const copyIds: string[] = [];
  for (const entry of shared) {
    const roster = rosterById.get(entry.id);
    let copyId: string | null = null;
    if (roster && !roster.loadError) {
      try {
        copyId = await writeOneCopy(
          drive,
          shareId,
          roster,
          existingById.get(entry.id)?.driveFileId
        );
      } catch (err) {
        logError('writeSubShareRosterCopies', err, { shareId });
      }
    }
    copyId ??= await keptCopyId(
      drive,
      shareId,
      entry,
      existingById.get(entry.id)
    );
    if (copyId) {
      sharedRosters.push({ ...entry, driveFileId: copyId });
      copyIds.push(copyId);
    } else {
      sharedRosters.push(entry);
      for (const email of emails) {
        failedPairs.push({ email, fileId: entry.driveFileId });
      }
    }
  }

  const granted = await resolveSubShareDriveGrants({
    driveService: drive,
    fileIds: copyIds,
    emails,
    scope,
  });
  return {
    sharedRosters,
    driveGrants: granted.driveGrants,
    failedPairs: [...failedPairs, ...granted.failedPairs],
  };
}
