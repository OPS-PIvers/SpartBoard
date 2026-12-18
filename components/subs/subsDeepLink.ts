export interface SubsDeepLink {
  shareId: string;
  boardId?: string;
}

function isUsableId(raw: string): boolean {
  return raw.length > 0 && raw !== '.' && raw !== '..' && !raw.includes('/');
}

function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export function parseSubsDeepLink(pathname: string): SubsDeepLink | null {
  const segments = pathname.split('/').filter((s) => s.length > 0);
  if (segments[0] !== 'subs' || segments[1] !== 's') return null;
  if (segments.length < 3 || segments.length > 4) return null;

  const shareId = decode(segments[2]);
  if (shareId === null || !isUsableId(shareId)) return null;
  if (segments.length === 3) return { shareId };

  const boardId = decode(segments[3]);
  if (boardId === null || !isUsableId(boardId)) return null;
  return { shareId, boardId };
}

export function subsDeepLinkPath(shareId: string, boardId?: string): string {
  const base = `/subs/s/${encodeURIComponent(shareId)}`;
  return boardId ? `${base}/${encodeURIComponent(boardId)}` : base;
}
