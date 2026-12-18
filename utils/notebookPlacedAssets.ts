import { PlacedNotebookAsset } from '@/types';

export const DEFAULT_PLACED_ASSET_WIDTH_FRAC = 0.18;
export const MIN_PLACED_ASSET_WIDTH_FRAC = 0.04;
export const MAX_PLACED_ASSET_WIDTH_FRAC = 1;

export const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

export const clampWidthFrac = (n: number): number =>
  Math.min(
    MAX_PLACED_ASSET_WIDTH_FRAC,
    Math.max(MIN_PLACED_ASSET_WIDTH_FRAC, n)
  );

export const clampPosFrac = (n: number, sizeFrac: number): number =>
  Math.min(Math.max(0, 1 - sizeFrac), Math.max(0, n));

export const assetsForPage = (
  all: PlacedNotebookAsset[],
  notebookId: string,
  page: number
): PlacedNotebookAsset[] =>
  all.filter((a) => a.notebookId === notebookId && a.page === page);

export const createPlacedAsset = (params: {
  notebookId: string;
  page: number;
  url: string;
  xFrac: number;
  yFrac: number;
  wFrac?: number;
}): PlacedNotebookAsset => {
  const wFrac = clampWidthFrac(params.wFrac ?? DEFAULT_PLACED_ASSET_WIDTH_FRAC);
  return {
    id: crypto.randomUUID(),
    notebookId: params.notebookId,
    page: params.page,
    url: params.url,
    xFrac: clampPosFrac(params.xFrac - wFrac / 2, wFrac),
    yFrac: clampPosFrac(params.yFrac - wFrac / 2, wFrac),
    wFrac,
  };
};

export const updatePlacedAsset = (
  all: PlacedNotebookAsset[],
  id: string,
  patch: Partial<Pick<PlacedNotebookAsset, 'xFrac' | 'yFrac' | 'wFrac'>>
): PlacedNotebookAsset[] =>
  all.map((a) => {
    if (a.id !== id) return a;
    const wFrac =
      patch.wFrac !== undefined ? clampWidthFrac(patch.wFrac) : a.wFrac;
    const xFrac = patch.xFrac ?? a.xFrac;
    const yFrac = patch.yFrac ?? a.yFrac;
    return {
      ...a,
      xFrac: clampPosFrac(xFrac, wFrac),
      yFrac: clampPosFrac(yFrac, wFrac),
      wFrac,
    };
  });

export const removePlacedAsset = (
  all: PlacedNotebookAsset[],
  id: string
): PlacedNotebookAsset[] => all.filter((a) => a.id !== id);

export const remapPlacedAssetPages = (
  assets: PlacedNotebookAsset[],
  notebookId: string,
  remap: (page: number) => number | null
): PlacedNotebookAsset[] => {
  const next: PlacedNotebookAsset[] = [];
  for (const asset of assets) {
    if (asset.notebookId !== notebookId) {
      next.push(asset);
      continue;
    }
    const page = remap(asset.page);
    if (page === null) continue;
    next.push({ ...asset, page });
  }
  return next;
};
