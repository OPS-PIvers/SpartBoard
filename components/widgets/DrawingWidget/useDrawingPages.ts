import { useCallback } from 'react';
import { DrawableObject, DrawingConfig, DrawingPage } from '@/types';
import {
  clampPageIndex,
  deletePage,
  insertBlankPage,
  movePage,
} from './pageHelpers';

interface UseDrawingPagesOptions {
  config: DrawingConfig & { pages: DrawingPage[]; currentPage: number };
  updateConfig: (next: Partial<DrawingConfig>) => void;
  onPageRemoved?: (pageId: string) => void;
}

interface UseDrawingPagesResult {
  pages: DrawingPage[];
  currentPage: number;
  goToPage: (index: number) => void;
  addPage: () => void;
  removePage: (index: number) => void;
  movePageLeft: (index: number) => void;
  movePageRight: (index: number) => void;
  renamePage: (index: number, title: string) => void;
}

export const useDrawingPages = ({
  config,
  updateConfig,
  onPageRemoved,
}: UseDrawingPagesOptions): UseDrawingPagesResult => {
  const pages = config.pages;
  const currentPage = clampPageIndex(config.currentPage, pages.length);

  const goToPage = useCallback(
    (index: number) => {
      const next = clampPageIndex(index, pages.length);
      if (next === currentPage) return;
      updateConfig({ currentPage: next });
    },
    [pages.length, currentPage, updateConfig]
  );

  const addPage = useCallback(() => {
    const nextPages = insertBlankPage(pages, currentPage);
    updateConfig({ pages: nextPages, currentPage: currentPage + 1 });
  }, [pages, currentPage, updateConfig]);

  const removePage = useCallback(
    (index: number) => {
      if (index < 0 || index >= pages.length) return;
      const removedId = pages[index].id;
      const { pages: nextPages } = deletePage(pages, index);
      let nextCurrent = currentPage;
      if (index < currentPage) nextCurrent = currentPage - 1;
      else if (index === currentPage)
        nextCurrent = Math.min(index, nextPages.length - 1);
      nextCurrent = clampPageIndex(nextCurrent, nextPages.length);
      updateConfig({ pages: nextPages, currentPage: nextCurrent });
      onPageRemoved?.(removedId);
    },
    [pages, currentPage, updateConfig, onPageRemoved]
  );

  const movePageLeft = useCallback(
    (index: number) => {
      if (index <= 0 || index >= pages.length) return;
      const nextPages = movePage(pages, index, index - 1);
      const nextCurrent =
        currentPage === index
          ? index - 1
          : currentPage === index - 1
            ? index
            : currentPage;
      updateConfig({ pages: nextPages, currentPage: nextCurrent });
    },
    [pages, currentPage, updateConfig]
  );

  const movePageRight = useCallback(
    (index: number) => {
      if (index < 0 || index >= pages.length - 1) return;
      const nextPages = movePage(pages, index, index + 1);
      const nextCurrent =
        currentPage === index
          ? index + 1
          : currentPage === index + 1
            ? index
            : currentPage;
      updateConfig({ pages: nextPages, currentPage: nextCurrent });
    },
    [pages, currentPage, updateConfig]
  );

  const renamePage = useCallback(
    (index: number, title: string) => {
      if (index < 0 || index >= pages.length) return;
      const trimmed = title.trim();
      const current = pages[index].title ?? '';
      if (trimmed === current) return;
      const nextPages = pages.map((p, i) =>
        i === index
          ? trimmed === ''
            ? (() => {
                const { title: _t, ...rest } = p;
                void _t;
                return rest;
              })()
            : { ...p, title: trimmed }
          : p
      );
      updateConfig({ pages: nextPages });
    },
    [pages, updateConfig]
  );

  return {
    pages,
    currentPage,
    goToPage,
    addPage,
    removePage,
    movePageLeft,
    movePageRight,
    renamePage,
  };
};

export type { DrawableObject };
