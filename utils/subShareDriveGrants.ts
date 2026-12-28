import type { SubstituteShareDriveGrant, SubstituteShareRoster } from '@/types';
import type { DriveFilePermission } from '@/utils/googleDriveService';

export interface RosterGrantingDrive {
  listFilePermissions: (fileId: string) => Promise<Array<DriveFilePermission>>;
  grantUserReaderPermission: (fileId: string, email: string) => Promise<string>;
}

export interface ResolvedDriveGrants {
  driveGrants: SubstituteShareDriveGrant[];
  failedPairs: Array<{ email: string; fileId: string }>;
}

export async function resolveSubShareDriveGrants({
  driveService,
  fileIds,
  emails,
  scope,
}: {
  driveService: RosterGrantingDrive | null | undefined;
  fileIds: string[];
  emails: string[];
  scope: string;
}): Promise<ResolvedDriveGrants> {
  const driveGrants: SubstituteShareDriveGrant[] = [];
  const failedPairs: Array<{ email: string; fileId: string }> = [];
  if (emails.length === 0 || fileIds.length === 0) {
    return { driveGrants, failedPairs };
  }
  if (!driveService) {
    for (const fileId of fileIds) {
      for (const email of emails) failedPairs.push({ email, fileId });
    }
    return { driveGrants, failedPairs };
  }

  for (const fileId of fileIds) {
    let existingPerms: Awaited<
      ReturnType<RosterGrantingDrive['listFilePermissions']>
    > = [];
    try {
      existingPerms = await driveService.listFilePermissions(fileId);
    } catch (err) {
      console.error(
        `[${scope}] listFilePermissions(${fileId}) failed; will fall back to grant calls:`,
        err
      );
    }
    for (const email of emails) {
      const lower = email.toLowerCase();
      const existing = existingPerms.find(
        (p) =>
          p.type === 'user' &&
          p.emailAddress?.toLowerCase() === lower &&
          typeof p.id === 'string'
      );
      if (existing) {
        driveGrants.push({ email, fileId, permissionId: existing.id });
        continue;
      }
      try {
        const permissionId = await driveService.grantUserReaderPermission(
          fileId,
          email
        );
        driveGrants.push({ email, fileId, permissionId });
      } catch (err) {
        console.error(
          `[${scope}] Drive grant failed for ${email} on ${fileId}:`,
          err
        );
        failedPairs.push({ email, fileId });
      }
    }
  }
  return { driveGrants, failedPairs };
}

export function grantedRosters(
  rosters: SubstituteShareRoster[] | undefined,
  grants: SubstituteShareDriveGrant[]
): SubstituteShareRoster[] | undefined {
  const grantedFileIds = new Set(grants.map((g) => g.fileId));
  const granted = (rosters ?? []).filter((r) =>
    grantedFileIds.has(r.driveFileId)
  );
  return granted.length > 0 ? granted : undefined;
}

export function subShareWarner(
  onWarnings: ((messages: string[]) => void) | undefined,
  toast: (message: string, type: 'warning' | 'error') => void
) {
  const messages: string[] = [];
  const warn = (message: string, type: 'warning' | 'error') => {
    if (onWarnings) messages.push(message);
    else toast(message, type);
  };
  return Object.assign(warn, {
    flush: () => {
      if (onWarnings && messages.length > 0) onWarnings(messages);
    },
  });
}
