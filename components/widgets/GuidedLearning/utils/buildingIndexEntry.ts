import type {
  GuidedLearningBuildingSetIndex,
  GuidedLearningMode,
} from '@/types';

export const BUILDING_INDEX_META_ID = '_meta';
export const BUILDING_INDEX_CONTROL_IDS: ReadonlySet<string> = new Set([
  BUILDING_INDEX_META_ID,
  '_lock',
]);

const MODES = new Set<string>(['structured', 'guided', 'explore', 'tour']);

const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

function storedThumbnail(
  d: Record<string, unknown>,
  url: string
): string | null {
  const thumbs = d.slideThumbnails;
  if (!thumbs || typeof thumbs !== 'object') return null;
  const thumb = (thumbs as Record<string, unknown>)[url];
  return typeof thumb === 'string' ? thumb : null;
}

function firstTourThumbnail(d: Record<string, unknown>): string {
  if (d.mode !== 'tour' || !Array.isArray(d.steps)) return '';
  for (const step of d.steps as unknown[]) {
    const url = (step as { tour?: { thumbnail?: { url?: unknown } } } | null)
      ?.tour?.thumbnail?.url;
    if (typeof url === 'string' && url) return url;
  }
  return '';
}

function pickThumbnail(d: Record<string, unknown>): string {
  const urls = Array.isArray(d.imageUrls) ? (d.imageUrls as unknown[]) : [];
  const kinds = Array.isArray(d.imageKinds) ? (d.imageKinds as unknown[]) : [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    if ((kinds[i] ?? 'image') !== 'video' && typeof url === 'string') {
      return storedThumbnail(d, url) ?? url;
    }
  }
  return firstTourThumbnail(d);
}

export function buildBuildingIndexEntry(
  id: string,
  data: unknown
): GuidedLearningBuildingSetIndex | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const steps = Array.isArray(d.steps) ? (d.steps as unknown[]) : [];
  const updatedAt = num(d.updatedAt, 0);
  return {
    id,
    title: typeof d.title === 'string' ? d.title : '',
    description: typeof d.description === 'string' ? d.description : null,
    stepCount: steps.length,
    mode:
      typeof d.mode === 'string' && MODES.has(d.mode)
        ? (d.mode as GuidedLearningMode)
        : 'structured',
    thumbnail: pickThumbnail(d),
    createdAt: num(d.createdAt, updatedAt),
    updatedAt,
    hasLiveTour: d.mode === 'tour' || d.hasLiveTour === true,
    isHelpCenter: d.helpCenter === true,
    folderId: typeof d.folderId === 'string' ? d.folderId : null,
    order: typeof d.order === 'number' ? d.order : null,
    ...(typeof d.orgId === 'string' && d.orgId ? { orgId: d.orgId } : {}),
  };
}
