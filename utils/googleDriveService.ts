import { DRIVE_APP_FOLDER } from '@/config/devProject';
import { Dashboard } from '@/types';
import { authError } from './driveAuthErrors';
import { isInAppFolder, type DriveParentMeta } from './driveAppFolder';
import { migrateBoardWidgets } from './migration';
import {
  DRIVE_API_URL,
  DRIVE_UPLOAD_API_URL as UPLOAD_API_URL,
  DriveSession,
  driveQueryEscape,
  type DriveTokenRefresher,
} from './driveRequest';

const GOOGLE_DOC_MIME_TYPE = 'application/vnd.google-apps.document';
const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const DEFAULT_TIMEOUT = 15000;
const UPLOAD_TIMEOUT = 5 * 60 * 1000;
const UPLOAD_FLOOR_BYTES_PER_SECOND = 250_000;
const LARGE_UPLOAD_BYTES = 10 * 1024 * 1024;

export const uploadTimeoutMs = (bytes: number): number => {
  const scaled =
    DEFAULT_TIMEOUT + Math.ceil((bytes / UPLOAD_FLOOR_BYTES_PER_SECOND) * 1000);
  return bytes < LARGE_UPLOAD_BYTES ? scaled : Math.max(UPLOAD_TIMEOUT, scaled);
};
const DRIVE_RECONNECT_MESSAGE =
  'Google Drive needs you to sign in again. Reconnect Google Drive and try again.';

const CONSUMER_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'me.com',
]);

export interface DrivePermission {
  id: string;
  emailAddress?: string;
  role?: string;
  type?: string;
  domain?: string;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  webContentLink?: string;
  thumbnailLink?: string;
}

interface DriveFileListResponse {
  files?: DriveFile[];
}

interface DriveFileCreateResponse {
  id: string;
  name: string;
}

const privateBackupIds = new Set<string>();
const stuckSharedBackupIds = new Set<string>();

class DrivePermissionForbiddenError extends Error {}

const backupBoardId = (content: string): string | undefined => {
  try {
    return (JSON.parse(content) as Partial<Dashboard> | null)?.id;
  } catch {
    return undefined;
  }
};

const quietForbiddenError = async (
  response: Response,
  message: string
): Promise<Error> => {
  let reason = '';
  try {
    const body = (await response.json()) as {
      error?: { errors?: Array<{ reason?: string }> };
    };
    reason = body.error?.errors?.[0]?.reason ?? '';
  } catch {
    // Unreadable body: stays stuck.
  }
  return /rateLimitExceeded|dailyLimitExceeded/i.test(reason)
    ? new Error(`${message} (${reason})`)
    : new DrivePermissionForbiddenError(message);
};

export interface DownloadedDriveFile {
  blob: Blob;
  mimeType: string;
  name: string;
}

export interface DriveFilePermission {
  id: string;
  emailAddress?: string;
  role?: string;
  type?: string;
}

export class GoogleDriveService {
  private session: DriveSession;
  private backupClaims = new Map<string, string>();

  constructor(accessToken: string, onTokenExpire?: DriveTokenRefresher) {
    this.session = new DriveSession(accessToken, onTokenExpire);
  }

  private get accessToken(): string {
    return this.session.accessToken;
  }

  private get headers() {
    return {
      Authorization: `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json',
    };
  }

  private fetchWithRetry(
    url: string,
    options: RequestInit = {},
    timeoutMs = DEFAULT_TIMEOUT
  ): Promise<Response> {
    return this.session.request(url, options, { timeoutMs });
  }

  async listFiles(query?: string, orderBy?: string): Promise<DriveFile[]> {
    const url = new URL(`${DRIVE_API_URL}/files`);
    url.searchParams.append(
      'fields',
      'files(id, name, mimeType, webViewLink, webContentLink, thumbnailLink)'
    );
    if (query) {
      url.searchParams.append('q', query);
    }
    if (orderBy) {
      url.searchParams.append('orderBy', orderBy);
    }

    const response = await this.fetchWithRetry(url.toString(), {
      headers: this.headers,
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw authError('Google Drive access expired. Please sign in again.');
      }
      throw new Error(
        `Failed to list Drive files: ${response.statusText} (${response.status})`
      );
    }

    const data = (await response.json()) as DriveFileListResponse;
    return data.files ?? [];
  }

  async findFolder(
    folderName: string,
    parentId?: string
  ): Promise<string | null> {
    return this.session.findFolder(folderName, parentId);
  }

  getOrCreateFolder(folderName: string, parentId?: string): Promise<string> {
    return this.session.getOrCreateFolder(folderName, parentId);
  }

  async hasExistingAppFolder(): Promise<boolean> {
    try {
      const folderId = await this.findFolder(DRIVE_APP_FOLDER, 'root');
      if (folderId) return true;
      const legacyFolderId = await this.findFolder('SPART Board', 'root');
      return !!legacyFolderId;
    } catch (e) {
      console.warn(
        '[GoogleDriveService] hasExistingAppFolder probe failed:',
        e
      );
      return false;
    }
  }

  async renameFile(fileId: string, newName: string): Promise<void> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}`,
      {
        method: 'PATCH',
        headers: this.headers,
        body: JSON.stringify({ name: newName }),
      }
    );
    if (!response.ok) {
      const responseBody = await response.text();
      const statusText = response.statusText ? ` ${response.statusText}` : '';
      const bodyText = responseBody ? ` - ${responseBody}` : '';
      throw new Error(
        `Failed to rename Drive file/folder (${response.status}${statusText})${bodyText}`
      );
    }
  }

  async migrateAppFolderName(oldName: string, newName: string): Promise<void> {
    const existingNewFolderId = await this.findFolder(newName, 'root');
    if (existingNewFolderId) {
      return;
    }
    const oldFolderId = await this.findFolder(oldName, 'root');
    if (oldFolderId) {
      await this.renameFile(oldFolderId, newName);
    }
  }

  getFolderPath(path: string): Promise<string> {
    return this.session.getOrCreateFolderPath(
      DRIVE_APP_FOLDER,
      path.split('/').filter(Boolean)
    );
  }

  async exportDashboard(dashboard: Dashboard): Promise<string> {
    const folderId = await this.getFolderPath('Dashboards');
    const fileName = `${dashboard.name}.spart`;

    const metadata = {
      name: fileName,
      parents: [folderId],
      mimeType: 'application/json',
    };

    const fileContent = JSON.stringify(dashboard, null, 2);

    if (dashboard.driveFileId) {
      try {
        await this.keepBackupPrivate(dashboard.driveFileId);
        const uploadResponse = await this.putJsonContent(
          dashboard.driveFileId,
          fileContent
        );

        if (uploadResponse.ok) {
          return dashboard.driveFileId;
        }

        if (uploadResponse.status !== 404) {
          const errorBody = await uploadResponse.text();
          console.error('Drive API Error (Update Content):', errorBody);
          throw new Error('Failed to update dashboard in Drive');
        }
      } catch (e) {
        if (stuckSharedBackupIds.has(dashboard.driveFileId)) throw e;
        console.warn('Direct Drive update failed, falling back to search:', e);
      }
    }

    const sameName = (
      await this.listFiles(
        `name = '${driveQueryEscape(fileName)}' and '${driveQueryEscape(folderId)}' in parents and trashed = false`
      )
    ).filter((f) => f.name === fileName);
    const fileId = await this.findBackupOf(dashboard.id, sameName);

    if (fileId) {
      await this.keepBackupPrivate(fileId);

      await this.fetchWithRetry(`${DRIVE_API_URL}/files/${fileId}`, {
        method: 'PATCH',
        headers: this.headers,
        body: JSON.stringify({ name: fileName }),
      });

      const uploadResponse = await this.putJsonContent(fileId, fileContent);

      if (!uploadResponse.ok) {
        const errorBody = await uploadResponse.text();
        console.error('Drive API Error (Update Content):', errorBody);
        throw new Error('Failed to update dashboard in Drive');
      }
      return fileId;
    } else {
      const createResponse = await this.fetchWithRetry(
        `${DRIVE_API_URL}/files`,
        {
          method: 'POST',
          headers: this.headers,
          body: JSON.stringify(metadata),
        }
      );

      if (!createResponse.ok) {
        const errorBody = await createResponse.text();
        console.error('Drive API Error (Create Metadata):', errorBody);
        throw new Error('Failed to create dashboard metadata in Drive');
      }
      const file = (await createResponse.json()) as DriveFileCreateResponse;
      this.backupClaims.set(file.id, dashboard.id);

      const uploadResponse = await this.putJsonContent(file.id, fileContent);

      if (!uploadResponse.ok) {
        const errorBody = await uploadResponse.text();
        console.error('Drive API Error (Upload Content):', errorBody);
        throw new Error('Failed to upload dashboard content to Drive');
      }
      return file.id;
    }
  }

  private async findBackupOf(
    boardId: string,
    files: DriveFile[]
  ): Promise<string | null> {
    const empty: string[] = [];
    for (const { id } of files) {
      const response = await this.fetchWithRetry(
        `${DRIVE_API_URL}/files/${id}?alt=media`,
        { headers: this.headers }
      );
      if (response.status === 404) continue;
      if (!response.ok) {
        throw new Error('Failed to read dashboard backup from Drive');
      }
      const content = await response.text();
      if (content === '') empty.push(id);
      else if (backupBoardId(content) === boardId) return id;
    }
    const free = empty.find(
      (id) => (this.backupClaims.get(id) ?? boardId) === boardId
    );
    if (!free) return null;
    this.backupClaims.set(free, boardId);
    return free;
  }

  private putJsonContent(fileId: string, content: string): Promise<Response> {
    return this.fetchWithRetry(
      `${UPLOAD_API_URL}/files/${fileId}?uploadType=media`,
      {
        method: 'PATCH',
        headers: { ...this.headers, 'Content-Type': 'application/json' },
        body: content,
      }
    );
  }

  async createGoogleDocFromHtml(
    name: string,
    html: string,
    folderPath: string
  ): Promise<{ id: string; webViewLink: string }> {
    const folderId = await this.getFolderPath(folderPath);
    const boundary = `spart-${Date.now().toString(36)}`;
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.document',
        parents: [folderId],
      }) +
      `\r\n--${boundary}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n` +
      html +
      `\r\n--${boundary}--`;
    const response = await this.fetchWithRetry(
      `${UPLOAD_API_URL}/files?uploadType=multipart&fields=id,webViewLink`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
    if (!response.ok) {
      throw new Error(`Failed to create Google Doc: ${response.status}`);
    }
    return (await response.json()) as { id: string; webViewLink: string };
  }

  async uploadFile(
    file: File | Blob,
    fileName: string,
    folderPath: string = 'Misc',
    appProperties?: Record<string, string>,
    options?: { fixedTime?: string }
  ): Promise<DriveFile> {
    const folderId = await this.getFolderPath(folderPath);
    const fixedTime = options?.fixedTime;

    const metadata = {
      name: fileName,
      parents: [folderId],
      ...(appProperties ? { appProperties } : {}),
    };
    const createFile = (body: Record<string, unknown>) =>
      this.fetchWithRetry(`${DRIVE_API_URL}/files`, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify(body),
      });

    let createResponse = await createFile(
      fixedTime
        ? { ...metadata, createdTime: fixedTime, modifiedTime: fixedTime }
        : metadata
    );
    if (!createResponse.ok && fixedTime)
      createResponse = await createFile(metadata);

    if (!createResponse.ok) {
      this.session.forgetFolders();
      throw new Error('Failed to create file metadata in Drive');
    }

    const driveFile = (await createResponse.json()) as DriveFile;

    try {
      const uploadResponse = await this.session.request(
        `${UPLOAD_API_URL}/files/${driveFile.id}?uploadType=media`,
        {
          method: 'PATCH',
          headers: {
            ...this.headers,
            'Content-Type': (file as File).type || 'application/octet-stream',
          },
          body: file,
        },
        {
          timeoutMs: uploadTimeoutMs(file.size),
          ...(file.size < LARGE_UPLOAD_BYTES ? {} : { serverErrorRetries: 1 }),
        }
      );
      if (!uploadResponse.ok) {
        throw new Error('Failed to upload file content to Drive');
      }
    } catch (error) {
      await this.deleteFile(driveFile.id).catch(() => undefined);
      throw error;
    }

    if (fixedTime) {
      await this.fetchWithRetry(`${DRIVE_API_URL}/files/${driveFile.id}`, {
        method: 'PATCH',
        headers: this.headers,
        body: JSON.stringify({ modifiedTime: fixedTime }),
      }).catch(() => undefined);
    }

    const created = { ...driveFile, name: driveFile.name ?? fileName };
    try {
      const detailResponse = await this.fetchWithRetry(
        `${DRIVE_API_URL}/files/${driveFile.id}?fields=id,name,mimeType,webViewLink,webContentLink,thumbnailLink`,
        {
          headers: this.headers,
        }
      );
      if (!detailResponse.ok) return created;
      return (await detailResponse.json()) as DriveFile;
    } catch {
      return created;
    }
  }

  async keepBackupPrivate(fileId: string): Promise<void> {
    if (privateBackupIds.has(fileId)) return;
    const stuck = () =>
      new Error(`Board backup ${fileId} is shared and stays unsaved`);
    if (stuckSharedBackupIds.has(fileId)) throw stuck();
    try {
      const broad = (
        await this.listFilePermissions(fileId, { quietForbidden: true })
      ).filter((p) => p.type === 'domain' || p.type === 'anyone');
      for (const p of broad) {
        await this.deletePermission(fileId, p.id, { quietForbidden: true });
      }
    } catch (err) {
      if (err instanceof DrivePermissionForbiddenError) {
        stuckSharedBackupIds.add(fileId);
        throw Object.assign(stuck(), { cause: err });
      }
      throw err;
    }
    privateBackupIds.add(fileId);
  }

  async makePublic(fileId: string, domain?: string): Promise<void> {
    const permission =
      domain && !CONSUMER_DOMAINS.has(domain.toLowerCase())
        ? { role: 'reader', type: 'domain', domain }
        : { role: 'reader', type: 'anyone' };

    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}/permissions`,
      {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify(permission),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      console.error('Failed to share file:', error);
      throw new Error('Failed to share file in Drive');
    }
  }

  async listFilePermissions(
    fileId: string,
    { quietForbidden = false }: { quietForbidden?: boolean } = {}
  ): Promise<DrivePermission[]> {
    const out: DrivePermission[] = [];
    let pageToken: string | undefined;
    do {
      const url = new URL(`${DRIVE_API_URL}/files/${fileId}/permissions`);
      url.searchParams.set(
        'fields',
        'nextPageToken,permissions(id,type,role,emailAddress,domain)'
      );
      url.searchParams.set('pageSize', '100');
      url.searchParams.set('supportsAllDrives', 'true');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const response = await this.fetchWithRetry(url.toString(), {
        headers: this.headers,
      });
      if (!response.ok) {
        if (quietForbidden && response.status === 403) {
          throw await quietForbiddenError(
            response,
            `Not allowed to list permissions on ${fileId}`
          );
        }
        if (response.status === 401 || response.status === 403) {
          throw authError('Google Drive access expired. Please sign in again.');
        }
        const body = await response.text();
        throw new Error(
          `Failed to list permissions on ${fileId}: ${response.status} ${body.slice(0, 200)}`
        );
      }
      const data = (await response.json()) as {
        nextPageToken?: string;
        permissions?: Array<Partial<DrivePermission>>;
      };
      out.push(
        ...(data.permissions ?? []).filter(
          (p): p is DrivePermission => typeof p.id === 'string'
        )
      );
      pageToken = data.nextPageToken;
    } while (pageToken);
    return out;
  }

  async addLinkReaderPermission(
    fileId: string,
    target: { type: 'domain'; domain: string } | { type: 'anyone' }
  ): Promise<void> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}/permissions?sendNotificationEmail=false&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          role: 'reader',
          allowFileDiscovery: false,
          ...target,
        }),
      }
    );
    if (!response.ok) {
      if (response.status === 401) {
        throw authError('Google Drive access expired. Please sign in again.');
      }
      const body = await response.text();
      throw new Error(
        `Failed to share ${fileId}: ${response.status} ${body.slice(0, 200)}`
      );
    }
  }

  async getFileModifiedTime(fileId: string): Promise<number | null> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}?fields=modifiedTime&supportsAllDrives=true`,
      { headers: this.headers }
    );
    if (!response.ok) {
      if (response.status === 401) {
        throw authError('Google Drive access expired. Please sign in again.');
      }
      throw new Error(`Failed to read ${fileId}: ${response.status}`);
    }
    const data = (await response.json()) as { modifiedTime?: unknown };
    const ms =
      typeof data.modifiedTime === 'string'
        ? Date.parse(data.modifiedTime)
        : NaN;
    return Number.isFinite(ms) ? ms : null;
  }

  async grantUserReaderPermission(
    fileId: string,
    email: string
  ): Promise<string> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}/permissions?sendNotificationEmail=false`,
      {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify({
          role: 'reader',
          type: 'user',
          emailAddress: email,
        }),
      }
    );
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw authError('Google Drive access expired. Please sign in again.');
      }
      const body = await response.text();
      throw new Error(
        `Failed to grant Drive reader to ${email} on ${fileId}: ${response.status} ${body.slice(0, 200)}`
      );
    }
    const data = (await response.json()) as { id?: string };
    if (!data.id) {
      throw new Error(
        `Drive permission grant for ${email} returned no permissionId`
      );
    }
    return data.id;
  }

  async deletePermission(
    fileId: string,
    permissionId: string,
    { quietForbidden = false }: { quietForbidden?: boolean } = {}
  ): Promise<void> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}/permissions/${permissionId}?supportsAllDrives=true`,
      {
        method: 'DELETE',
        headers: this.headers,
      }
    );
    if (!response.ok && response.status !== 404) {
      if (quietForbidden && response.status === 403) {
        throw await quietForbiddenError(
          response,
          `Not allowed to delete Drive permission ${permissionId}`
        );
      }
      if (response.status === 401 || response.status === 403) {
        throw authError('Google Drive access expired. Please sign in again.');
      }
      const body = await response.text();
      throw new Error(
        `Failed to delete Drive permission ${permissionId}: ${response.status} ${body.slice(0, 200)}`
      );
    }
  }

  async getPermission(
    fileId: string,
    permissionId: string
  ): Promise<DriveFilePermission | null> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}/permissions/${permissionId}?fields=id,type,role,emailAddress&supportsAllDrives=true`,
      { headers: this.headers }
    );
    if (response.status === 404) return null;
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw authError('Google Drive access expired. Please sign in again.');
      }
      const body = await response.text();
      throw new Error(
        `Failed to read Drive permission ${permissionId}: ${response.status} ${body.slice(0, 200)}`
      );
    }
    return (await response.json()) as DriveFilePermission;
  }

  async getSignedInEmail(): Promise<string | null> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/about?fields=user(emailAddress)`,
      { headers: this.headers }
    );
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw authError('Google Drive access expired. Please sign in again.');
      }
      throw new Error(`Failed to read the Drive account: ${response.status}`);
    }
    const data = (await response.json()) as {
      user?: { emailAddress?: string };
    };
    return data.user?.emailAddress ?? null;
  }

  async getFileNameIfExists(fileId: string): Promise<string | null> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}?fields=name&supportsAllDrives=true`,
      { headers: this.headers }
    );
    if (response.status === 404) return null;
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw authError('Google Drive access expired. Please sign in again.');
      }
      throw new Error(
        `Failed to read Drive file ${fileId}: ${response.status}`
      );
    }
    const data = (await response.json()) as { name?: string };
    return data.name ?? '';
  }

  async updateFileContent(fileId: string, content: Blob): Promise<void> {
    const response = await this.fetchWithRetry(
      `${UPLOAD_API_URL}/files/${fileId}?uploadType=media`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': content.type || 'application/octet-stream',
        },
        body: content,
      }
    );

    if (!response.ok) {
      const error = await response.text();
      console.error('Failed to update Drive file content:', error);
      throw new Error('Failed to update file content in Drive');
    }
  }

  async copyFile(
    fileId: string,
    name: string,
    folderPath?: string
  ): Promise<DriveFile> {
    const parents = folderPath
      ? [await this.getFolderPath(folderPath)]
      : undefined;
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}/copy?fields=id,name,mimeType,webViewLink`,
      {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify(parents ? { name, parents } : { name }),
      }
    );
    if (!response.ok) {
      this.session.forgetFolders();
      throw new Error(`Failed to copy file: ${response.status}`);
    }
    return (await response.json()) as DriveFile;
  }

  async getShareableLink(fileId: string): Promise<string> {
    await this.makePublic(fileId);

    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}?fields=webViewLink`,
      { headers: this.headers }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[GoogleDriveService] Get Link Failed:', errorText);
      throw new Error(`Failed to get shareable link for ${fileId}`);
    }

    const data = (await response.json()) as { webViewLink: string };
    return data.webViewLink;
  }

  async deleteFile(fileId: string): Promise<void> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
        },
      }
    );

    if (!response.ok && response.status !== 404) {
      const error = await response.text();
      console.error('Failed to delete Drive file:', error);
      throw new Error('Failed to delete file from Google Drive');
    }
  }

  async trashFile(fileId: string): Promise<void> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}`,
      {
        method: 'PATCH',
        headers: this.headers,
        body: JSON.stringify({ trashed: true }),
      }
    );

    if (!response.ok && response.status !== 404) {
      const error = await response.text();
      console.error('Failed to trash Drive file:', error);
      throw new Error('Failed to move file to Google Drive trash');
    }
  }

  async importDashboard(fileId: string): Promise<Dashboard> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}?alt=media`,
      {
        headers: this.headers,
      }
    );

    if (!response.ok) {
      throw new Error('Failed to download dashboard from Drive');
    }

    const dashboard = (await response.json()) as Dashboard;
    return {
      ...dashboard,
      ...(Array.isArray(dashboard.widgets)
        ? { widgets: migrateBoardWidgets(dashboard.widgets) }
        : {}),
    };
  }

  async downloadFile(fileId: string): Promise<Blob> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}?alt=media`,
      {
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
        },
      }
    );

    if (!response.ok) {
      throw new Error(
        `Failed to download file from Drive (${response.status} ${response.statusText || 'Unknown error'})`
      );
    }

    return response.blob();
  }

  async listAppFolderFiles(folderPath: string): Promise<
    (DriveFile & {
      appProperties?: Record<string, string>;
      modifiedTime?: string;
    })[]
  > {
    const folderId = await this.getFolderPath(folderPath);
    const url = new URL(`${DRIVE_API_URL}/files`);
    url.searchParams.append(
      'q',
      `'${driveQueryEscape(folderId)}' in parents and trashed = false`
    );
    url.searchParams.append(
      'fields',
      'files(id, name, mimeType, appProperties, modifiedTime)'
    );
    url.searchParams.append('orderBy', 'modifiedTime desc');
    url.searchParams.append('pageSize', '1000');
    const response = await this.fetchWithRetry(url.toString(), {
      headers: this.headers,
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403)
        throw authError('Google Drive access expired. Please sign in again.');
      throw new Error(`Failed to list Drive files (${response.status})`);
    }
    const data = (await response.json()) as {
      files?: (DriveFile & {
        appProperties?: Record<string, string>;
        modifiedTime?: string;
      })[];
    };
    return data.files ?? [];
  }

  async addEditorPermission(
    fileId: string,
    emailAddress: string
  ): Promise<void> {
    const url = `${DRIVE_API_URL}/files/${fileId}/permissions?sendNotificationEmail=false`;
    const response = await this.fetchWithRetry(url, {
      method: 'POST',
      headers: {
        ...this.headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'user',
        role: 'writer',
        emailAddress: emailAddress,
      }),
    });

    if (!response.ok) {
      let errorBody = '';
      try {
        errorBody = await response.text();
      } catch (readError) {
        console.error(
          '[GoogleDriveService.addEditorPermission] Failed to read error body from Drive response',
          readError
        );
      }
      const parts: string[] = [
        'Failed to grant editor permission.',
        `status=${response.status}`,
      ];
      if (response.statusText) {
        parts.push(`statusText=${response.statusText}`);
      }
      if (errorBody) {
        parts.push(`body=${errorBody}`);
      }
      const message = parts.join(' ');
      console.error(
        '[GoogleDriveService.addEditorPermission] Drive API error',
        message
      );
      throw new Error(message);
    }
  }

  async isInAppFolder(
    fileId: string,
    folderPaths: readonly string[],
    marker?: string
  ): Promise<boolean> {
    return isInAppFolder(
      fileId,
      folderPaths,
      async (id) => {
        const res = await this.fetchWithRetry(
          `${DRIVE_API_URL}/files/${id}?fields=name,parents,trashed,appProperties`,
          { headers: this.headers }
        );
        return res.ok ? ((await res.json()) as DriveParentMeta) : null;
      },
      marker
    );
  }

  async getFileMetadata(fileId: string): Promise<DriveFile> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}?fields=id,name,mimeType,webViewLink,webContentLink`,
      {
        headers: this.headers,
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to get file metadata: ${response.statusText}`);
    }

    return (await response.json()) as DriveFile;
  }

  async exportFileText(fileId: string, mimeType: string): Promise<string> {
    let exportMimeType = '';
    let isExport = true;

    if (mimeType === 'application/vnd.google-apps.document') {
      exportMimeType = 'text/plain';
    } else if (mimeType === 'application/vnd.google-apps.presentation') {
      exportMimeType = 'text/plain';
    } else if (mimeType === 'application/vnd.google-apps.spreadsheet') {
      exportMimeType = 'text/csv';
    } else if (mimeType.startsWith('text/')) {
      isExport = false;
    } else {
      throw new Error('Unsupported file type for text extraction.');
    }

    const url = isExport
      ? `${DRIVE_API_URL}/files/${fileId}/export?mimeType=${exportMimeType}`
      : `${DRIVE_API_URL}/files/${fileId}?alt=media`;

    const response = await this.fetchWithRetry(url, {
      headers: this.headers,
    });

    if (!response.ok) {
      throw new Error(`Failed to extract text: ${response.statusText}`);
    }

    return response.text();
  }

  async downloadFileAsBlob(
    fileId: string,
    knownMetadata?: DriveFile
  ): Promise<DownloadedDriveFile> {
    const metadata = knownMetadata ?? (await this.getFileMetadata(fileId));
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}?alt=media`,
      { headers: this.headers }
    );
    if (!response.ok) {
      const bodyExcerpt = await response
        .text()
        .then((t) => t.slice(0, 200))
        .catch(() => '');
      const statusText = response.statusText || 'Unknown error';
      const suffix = bodyExcerpt ? ` — ${bodyExcerpt}` : '';
      throw new Error(
        `Failed to download file (${response.status} ${statusText})${suffix}`
      );
    }
    const blob = await response.blob();
    return {
      blob,
      mimeType: metadata.mimeType || blob.type || 'application/octet-stream',
      name: metadata.name || 'drive-file',
    };
  }

  async downloadDocumentAsBlob(
    fileId: string,
    googleDocAs: 'docx' | 'pdf' = 'docx'
  ): Promise<DownloadedDriveFile> {
    const metadata = await this.getFileMetadata(fileId);
    const sourceType = metadata.mimeType ?? '';

    if (sourceType !== GOOGLE_DOC_MIME_TYPE) {
      return this.downloadFileAsBlob(fileId, metadata);
    }

    if (googleDocAs === 'pdf') {
      const title = metadata.name ?? 'Google Doc';
      try {
        return {
          blob: await this.exportAsPdf(fileId),
          mimeType: 'application/pdf',
          name: title.toLowerCase().endsWith('.pdf') ? title : `${title}.pdf`,
        };
      } catch (err) {
        console.warn('[googleDrive] PDF export failed, reading as Word', err);
      }
    }

    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}/export?mimeType=${encodeURIComponent(DOCX_MIME_TYPE)}`,
      { headers: this.headers }
    );
    if (!response.ok) {
      throw new Error(
        `Failed to export the Google Doc (${response.status} ${response.statusText || 'Unknown error'}).`
      );
    }
    const name = metadata.name ?? 'Google Doc';
    return {
      blob: await response.blob(),
      mimeType: DOCX_MIME_TYPE,
      name: name.toLowerCase().endsWith('.docx') ? name : `${name}.docx`,
    };
  }

  async importAsGoogleFile(
    file: Blob,
    name: string,
    googleMimeType: string,
    folderPath = 'Imports'
  ): Promise<string> {
    const folderId = await this.getFolderPath(folderPath);
    const start = await this.fetchWithRetry(
      `${UPLOAD_API_URL}/files?uploadType=resumable&fields=id`,
      {
        method: 'POST',
        headers: {
          ...this.headers,
          'X-Upload-Content-Type': file.type || 'application/octet-stream',
          'X-Upload-Content-Length': String(file.size),
        },
        body: JSON.stringify({
          name,
          mimeType: googleMimeType,
          parents: [folderId],
        }),
      }
    );
    const location = start.headers.get('Location');
    if (start.status === 401 || start.status === 403) {
      throw new Error(DRIVE_RECONNECT_MESSAGE);
    }
    if (!start.ok || !location) {
      throw new Error(`Could not start the Drive upload (${start.status}).`);
    }
    const upload = await this.fetchWithRetry(
      location,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': file.type || 'application/octet-stream',
        },
        body: file,
      },
      UPLOAD_TIMEOUT
    );
    if (!upload.ok) {
      throw new Error(
        `Google Drive could not convert this file (${upload.status}).`
      );
    }
    return ((await upload.json()) as { id: string }).id;
  }

  async exportAsPdf(fileId: string): Promise<Blob> {
    const response = await this.fetchWithRetry(
      `${DRIVE_API_URL}/files/${fileId}/export?mimeType=application%2Fpdf`,
      { headers: this.headers },
      UPLOAD_TIMEOUT
    );
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      if (body.includes('exportSizeLimitExceeded')) {
        throw new Error(
          'These slides are too large for Google Drive to convert. Save them as a PDF and import the PDF.'
        );
      }
      if (response.status === 401 || response.status === 403) {
        throw new Error(DRIVE_RECONNECT_MESSAGE);
      }
      throw new Error(
        `Could not export the file as a PDF (${response.status} ${response.statusText || 'Unknown error'}).`
      );
    }
    return response.blob();
  }
}
