import { NotebookObjectLink, NotebookSection } from '@/types';

export interface PageListState {
  pageUrls: string[];
  pagePaths: string[];
  sections?: NotebookSection[];
  objectLinks?: NotebookObjectLink[];
  hiddenPages?: number[];
}

const cloneSections = (sections?: NotebookSection[]): NotebookSection[] =>
  (sections ?? []).map((s) => ({ ...s }));

const remapLinkPages = (
  links: NotebookObjectLink[] | undefined,
  remap: (page: number) => number | null
): NotebookObjectLink[] | undefined => {
  if (!links) return links;
  const next: NotebookObjectLink[] = [];
  for (const link of links) {
    const source = remap(link.sourcePage);
    const target = remap(link.targetPage);
    if (source === null || target === null) continue;
    next.push({ ...link, sourcePage: source, targetPage: target });
  }
  return next;
};

export const normalizeHiddenPages = (
  pages: number[] | undefined,
  pageCount: number
): number[] =>
  Array.from(new Set(pages ?? []))
    .filter((p) => Number.isInteger(p) && p >= 0 && p < pageCount)
    .sort((a, b) => a - b);

const remapHiddenPages = (
  hidden: number[] | undefined,
  remap: (page: number) => number | null
): number[] | undefined => {
  if (!hidden) return hidden;
  const next: number[] = [];
  for (const page of hidden) {
    const mapped = remap(page);
    if (mapped !== null) next.push(mapped);
  }
  return next.sort((a, b) => a - b);
};

export const toggleHiddenPage = (
  hidden: number[] | undefined,
  index: number
): number[] => {
  const current = hidden ?? [];
  return current.includes(index)
    ? current.filter((p) => p !== index).sort((a, b) => a - b)
    : [...current, index].sort((a, b) => a - b);
};

export const effectiveHiddenPages = (
  hidden: number[] | undefined,
  pageCount: number
): number[] => {
  const normalized = normalizeHiddenPages(hidden, pageCount);
  return normalized.length >= pageCount ? [] : normalized;
};

export const visiblePageIndices = (
  pageCount: number,
  hidden: number[] | undefined
): number[] => {
  const effective = new Set(effectiveHiddenPages(hidden, pageCount));
  return Array.from({ length: pageCount }, (_, i) => i).filter(
    (i) => !effective.has(i)
  );
};

export const visiblePositionOf = (
  page: number,
  pageCount: number,
  hidden: number[] | undefined
): number => {
  const visible = visiblePageIndices(pageCount, hidden);
  const exact = visible.indexOf(page);
  if (exact >= 0) return exact + 1;
  const before = visible.filter((p) => p < page).length;
  return Math.max(1, before);
};

export const nextVisiblePage = (
  page: number,
  dir: -1 | 1,
  pageCount: number,
  hidden: number[] | undefined
): number | null => {
  const effective = new Set(effectiveHiddenPages(hidden, pageCount));
  for (let p = page + dir; p >= 0 && p < pageCount; p += dir) {
    if (!effective.has(p)) return p;
  }
  return null;
};

export const clampPageIndex = (current: number, pageCount: number): number => {
  if (pageCount <= 0) return 0;
  if (current < 0) return 0;
  return Math.min(current, pageCount - 1);
};

export const sectionIndexOfPage = (
  sections: NotebookSection[] | undefined,
  i: number
): number =>
  (sections ?? []).findIndex(
    (s) => i >= s.startIndex && i < s.startIndex + s.pageCount
  );

export const insertBlankPage = (
  state: PageListState,
  afterIndex: number,
  url: string,
  path: string
): PageListState => {
  const insertAt = Math.min(Math.max(afterIndex + 1, 0), state.pageUrls.length);
  const pageUrls = [...state.pageUrls];
  const pagePaths = [...state.pagePaths];
  pageUrls.splice(insertAt, 0, url);
  pagePaths.splice(insertAt, 0, path);

  const sections = cloneSections(state.sections).map((s) => {
    if (insertAt <= s.startIndex) return { ...s, startIndex: s.startIndex + 1 };
    if (insertAt <= s.startIndex + s.pageCount)
      return { ...s, pageCount: s.pageCount + 1 };
    return s;
  });

  const objectLinks = remapLinkPages(state.objectLinks, (p) =>
    p >= insertAt ? p + 1 : p
  );
  const hiddenPages = remapHiddenPages(state.hiddenPages, (p) =>
    p >= insertAt ? p + 1 : p
  );

  return {
    pageUrls,
    pagePaths,
    sections: state.sections ? sections : undefined,
    objectLinks,
    hiddenPages,
  };
};

export const deletePage = (
  state: PageListState,
  index: number
): { state: PageListState; removedPath?: string } => {
  if (index < 0 || index >= state.pageUrls.length) return { state };
  const removedPath = state.pagePaths[index];
  const pageUrls = state.pageUrls.filter((_, i) => i !== index);
  const pagePaths = state.pagePaths.filter((_, i) => i !== index);

  const sections = cloneSections(state.sections)
    .map((s) => {
      if (index < s.startIndex) return { ...s, startIndex: s.startIndex - 1 };
      if (index < s.startIndex + s.pageCount)
        return { ...s, pageCount: s.pageCount - 1 };
      return s;
    })
    .filter((s) => s.pageCount > 0);

  const objectLinks = remapLinkPages(state.objectLinks, (p) => {
    if (p === index) return null;
    return p > index ? p - 1 : p;
  });
  const hiddenPages = remapHiddenPages(state.hiddenPages, (p) => {
    if (p === index) return null;
    return p > index ? p - 1 : p;
  });

  return {
    state: {
      pageUrls,
      pagePaths,
      sections: state.sections ? sections : undefined,
      objectLinks,
      hiddenPages,
    },
    removedPath,
  };
};

export const canMovePage = (
  state: PageListState,
  index: number,
  dir: -1 | 1
): boolean => {
  const target = index + dir;
  if (target < 0 || target >= state.pageUrls.length) return false;
  if (!state.sections || state.sections.length === 0) return true;
  return (
    sectionIndexOfPage(state.sections, index) ===
    sectionIndexOfPage(state.sections, target)
  );
};

export const movePage = (
  state: PageListState,
  index: number,
  dir: -1 | 1
): PageListState => {
  if (!canMovePage(state, index, dir)) return state;
  const target = index + dir;
  const pageUrls = [...state.pageUrls];
  const pagePaths = [...state.pagePaths];
  [pageUrls[index], pageUrls[target]] = [pageUrls[target], pageUrls[index]];
  [pagePaths[index], pagePaths[target]] = [pagePaths[target], pagePaths[index]];

  const swap = (p: number): number =>
    p === index ? target : p === target ? index : p;
  const objectLinks = remapLinkPages(state.objectLinks, swap);
  const hiddenPages = remapHiddenPages(state.hiddenPages, swap);

  return {
    pageUrls,
    pagePaths,
    sections: state.sections,
    objectLinks,
    hiddenPages,
  };
};

export const blankPageSvg = (width = 1280, height = 960): string =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
  `viewBox="0 0 ${width} ${height}">` +
  `<rect x="0" y="0" width="100%" height="100%" fill="#ffffff"/>` +
  `<g class="foreground"></g></svg>`;
