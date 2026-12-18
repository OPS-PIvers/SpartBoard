const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

export function driveIdFromSlideUrl(url: string): string | null {
  if (hostOf(url) !== 'lh3.googleusercontent.com') return null;
  return /^\/d\/([^/?#=]+)/.exec(new URL(url).pathname)?.[1] ?? null;
}

export function storagePathFromSlideUrl(url: string): string | null {
  if (hostOf(url) !== 'firebasestorage.googleapis.com') return null;
  const encoded = /\/o\/([^?#]+)/.exec(new URL(url).pathname)?.[1];
  if (!encoded) return null;
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

export function slideMediaRef(
  url: string
): { storagePath: string } | { driveFileId: string } | null {
  const driveFileId = driveIdFromSlideUrl(url);
  if (driveFileId) return { driveFileId };
  const storagePath = storagePathFromSlideUrl(url);
  if (storagePath && !storagePath.startsWith('quiz_tts_cache/'))
    return { storagePath };
  return null;
}

export function fileRefsIn(
  value: unknown,
  into: Set<string> = new Set(),
  depth = 0
): Set<string> {
  if (depth > 16 || value === null || value === undefined) return into;
  if (typeof value === 'string') {
    into.add(value);
    const ref = slideMediaRef(value);
    if (ref) into.add('storagePath' in ref ? ref.storagePath : ref.driveFileId);
  } else if (Array.isArray(value)) {
    for (const item of value) fileRefsIn(item, into, depth + 1);
  } else if (typeof value === 'object') {
    for (const item of Object.values(value)) fileRefsIn(item, into, depth + 1);
  }
  return into;
}

interface StepMediaFields {
  audioUrl?: string;
  audioStoragePath?: string;
  videoUrl?: string;
  videoStoragePath?: string;
  narration?: { url?: string; storagePath?: string };
}

function stepMediaPaths(
  steps: readonly StepMediaFields[] | undefined
): string[] {
  return (steps ?? []).flatMap((step) =>
    [
      step.audioStoragePath,
      step.videoStoragePath,
      step.narration?.storagePath,
      ...[step.audioUrl, step.videoUrl, step.narration?.url].map((url) => {
        const ref = url ? slideMediaRef(url) : null;
        return ref && 'storagePath' in ref ? ref.storagePath : undefined;
      }),
    ].filter((p): p is string => !!p && !p.startsWith('quiz_tts_cache/'))
  );
}

export function withSlideFileRefs<
  T extends {
    imageUrls: string[];
    imagePaths?: string[];
    driveFileIds?: string[];
    slideThumbnails?: Record<string, string>;
    steps?: readonly StepMediaFields[];
    welcomeImageUrl?: string;
  },
>(set: T): T {
  const {
    imagePaths: _paths,
    driveFileIds: _ids,
    slideThumbnails: _t,
    ...rest
  } = set;
  const thumbs = Object.fromEntries(
    set.imageUrls.flatMap((url) => {
      const thumb = set.slideThumbnails?.[url];
      return thumb ? [[url, thumb] as const] : [];
    })
  );
  const ownedUrls = [
    ...set.imageUrls,
    ...(set.welcomeImageUrl ? [set.welcomeImageUrl] : []),
  ];
  const derivedPaths = [...ownedUrls, ...Object.values(thumbs)].flatMap(
    (url) => {
      const ref = slideMediaRef(url);
      return ref && 'storagePath' in ref ? [ref.storagePath] : [];
    }
  );
  const imagePaths = [
    ...new Set(
      [
        ...(set.imagePaths ?? []),
        ...derivedPaths,
        ...stepMediaPaths(set.steps),
      ].filter(Boolean)
    ),
  ];
  const driveFileIds = [
    ...new Set(
      ownedUrls.flatMap((url) => {
        const id = driveIdFromSlideUrl(url);
        return id ? [id] : [];
      })
    ),
  ];
  return {
    ...rest,
    ...(imagePaths.length > 0 ? { imagePaths } : {}),
    ...(driveFileIds.length > 0 ? { driveFileIds } : {}),
    ...(Object.keys(thumbs).length > 0 ? { slideThumbnails: thumbs } : {}),
  } as T;
}
