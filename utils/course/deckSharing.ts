import type { DrivePermission } from '@/utils/googleDriveService';
import type { CourseDeckSharing } from '@/functions/src/shared/course';

export interface DeckSharingDrive {
  listFilePermissions(fileId: string): Promise<DrivePermission[]>;
  addLinkReaderPermission(
    fileId: string,
    target: { type: 'domain'; domain: string } | { type: 'anyone' }
  ): Promise<void>;
  deletePermission(fileId: string, permissionId: string): Promise<void>;
  getFileModifiedTime(fileId: string): Promise<number | null>;
}

export interface DeckState {
  sharing: CourseDeckSharing;
  modifiedAt: number | null;
}

export function emailDomain(email: string | null | undefined): string | null {
  const at = email?.lastIndexOf('@') ?? -1;
  if (!email || at < 0 || at === email.length - 1) return null;
  return email.slice(at + 1).toLowerCase();
}

export function deckSharingOf(
  permissions: readonly DrivePermission[],
  domain: string
): Exclude<CourseDeckSharing, 'unknown'> {
  if (permissions.some((p) => p.type === 'anyone')) return 'anyone';
  const d = domain.toLowerCase();
  if (
    permissions.some(
      (p) => p.type === 'domain' && p.domain?.toLowerCase() === d
    )
  )
    return 'domain';
  return 'private';
}

export async function readDeckState(
  drive: DeckSharingDrive,
  fileId: string,
  domain: string
): Promise<DeckState> {
  const [perms, modified] = await Promise.allSettled([
    drive.listFilePermissions(fileId),
    drive.getFileModifiedTime(fileId),
  ]);
  return {
    sharing:
      perms.status === 'fulfilled'
        ? deckSharingOf(perms.value, domain)
        : 'unknown',
    modifiedAt: modified.status === 'fulfilled' ? modified.value : null,
  };
}

export class DeckStillPublicError extends Error {
  constructor() {
    super('The deck is still shared with anyone who has the link.');
    this.name = 'DeckStillPublicError';
  }
}

export async function setDeckSharing(
  drive: DeckSharingDrive,
  fileId: string,
  level: 'domain' | 'anyone',
  domain: string
): Promise<void> {
  const perms = await drive.listFilePermissions(fileId);
  const d = domain.toLowerCase();
  if (level === 'domain') {
    for (const p of perms.filter((x) => x.type === 'anyone'))
      await drive.deletePermission(fileId, p.id);
  }
  const hasDomain = perms.some(
    (p) => p.type === 'domain' && p.domain?.toLowerCase() === d
  );
  if (!hasDomain)
    await drive.addLinkReaderPermission(fileId, { type: 'domain', domain: d });
  if (level === 'anyone') {
    if (!perms.some((p) => p.type === 'anyone'))
      await drive.addLinkReaderPermission(fileId, { type: 'anyone' });
    return;
  }
  if (perms.some((p) => p.type === 'anyone')) {
    const after = await drive.listFilePermissions(fileId);
    if (after.some((p) => p.type === 'anyone'))
      throw new DeckStillPublicError();
  }
}
