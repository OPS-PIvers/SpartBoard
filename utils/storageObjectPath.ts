export function storageObjectPath(
  value: string,
  bucket: string
): string | null {
  const raw = value.trim();
  let path: string;
  if (/^gs:\/\//i.test(raw)) {
    const rest = raw.slice(5);
    const slash = rest.indexOf('/');
    if (slash <= 0 || rest.slice(0, slash) !== bucket) return null;
    path = rest.slice(slash + 1);
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    const prefix = `/v0/b/${encodeURIComponent(bucket)}/o/`;
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'firebasestorage.googleapis.com' ||
      !url.pathname.startsWith(prefix)
    ) {
      return null;
    }
    try {
      path = decodeURIComponent(url.pathname.slice(prefix.length));
    } catch {
      return null;
    }
  } else {
    path = raw;
  }
  path = path.replace(/^\/+/, '');
  if (
    !path ||
    path.split('/').some((part) => part === '' || part === '.' || part === '..')
  ) {
    return null;
  }
  return path;
}

export const ADMIN_ASSET_PREFIXES = [
  'admin_backgrounds/',
  'admin_weather/',
  'admin_stickers/',
  'admin_work_symbols/',
  'global_pdfs/',
] as const;

export const isOwnUploadPath = (
  path: string,
  uid: string | undefined
): boolean => !!uid && path.startsWith(`users/${uid}/`);

export const isAdminAssetPath = (path: string): boolean =>
  ADMIN_ASSET_PREFIXES.some((prefix) => path.startsWith(prefix));
