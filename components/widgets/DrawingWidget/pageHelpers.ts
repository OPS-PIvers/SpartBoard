import { DrawableObject, DrawingPage } from '@/types';

export const clampPageIndex = (current: number, pageCount: number): number => {
  if (!Number.isFinite(current)) return 0;
  if (pageCount <= 0) return 0;
  if (current < 0) return 0;
  return Math.min(Math.trunc(current), pageCount - 1);
};

export const insertBlankPage = (
  pages: readonly DrawingPage[],
  afterIndex: number
): DrawingPage[] => {
  const insertAt = Math.min(Math.max(afterIndex + 1, 0), pages.length);
  const next: DrawingPage[] = [...pages];
  next.splice(insertAt, 0, { id: crypto.randomUUID(), objects: [] });
  return next;
};

export const deletePage = (
  pages: readonly DrawingPage[],
  index: number
): { pages: DrawingPage[]; removedObjects: DrawableObject[] } => {
  if (index < 0 || index >= pages.length) {
    return { pages: [...pages], removedObjects: [] };
  }
  const removedObjects = pages[index].objects;
  if (pages.length === 1) {
    return {
      pages: [{ id: crypto.randomUUID(), objects: [] }],
      removedObjects,
    };
  }
  const next = pages.filter((_, i) => i !== index);
  return { pages: next, removedObjects };
};

export const movePage = (
  pages: readonly DrawingPage[],
  from: number,
  to: number
): DrawingPage[] => {
  if (from < 0 || from >= pages.length) return [...pages];
  if (to < 0 || to >= pages.length) return [...pages];
  if (from === to) return [...pages];
  const next: DrawingPage[] = [...pages];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};
