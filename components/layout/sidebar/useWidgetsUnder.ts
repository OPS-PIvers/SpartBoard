import { useEffect, useMemo, useState, type RefObject } from 'react';
import { useDashboardCanvasSelector } from '@/context/dashboardCanvasStore';
import type { Dashboard } from '@/types';

const EDGE_SLACK_PX = 4;

const shownWidgetKey = (board: Dashboard | null): string =>
  (board?.widgets ?? [])
    .filter((w) => !w.minimized)
    .map((w) => w.id)
    .sort()
    .join('\n');

const marginAround = (rect: DOMRect): string =>
  [
    rect.top,
    window.innerWidth - rect.right,
    window.innerHeight - rect.bottom,
    rect.left,
  ]
    .map((gap) => `${-Math.round(gap + EDGE_SLACK_PX)}px`)
    .join(' ');

function watchWidgetsUnder(
  area: HTMLElement,
  board: HTMLElement,
  shownIds: ReadonlySet<string>,
  onChange: (covered: boolean) => void
): () => void {
  let observer: IntersectionObserver | null = null;
  let observed = new Set<Element>();
  let covering = new Set<Element>();

  const report = () => onChange(covering.size > 0);

  const syncWidgets = () => {
    const next = new Set(
      Array.from(board.children).filter(
        (el) =>
          el instanceof HTMLElement && shownIds.has(el.dataset.widgetId ?? '')
      )
    );
    for (const el of observed) {
      if (next.has(el)) continue;
      observer?.unobserve(el);
      covering.delete(el);
    }
    for (const el of next) if (!observed.has(el)) observer?.observe(el);
    observed = next;
  };

  const rebuild = () => {
    observer?.disconnect();
    observed = new Set();
    covering = new Set();
    observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting && observed.has(target)) covering.add(target);
          else covering.delete(target);
        }
        report();
      },
      {
        root: document,
        rootMargin: marginAround(area.getBoundingClientRect()),
      }
    );
    syncWidgets();
  };

  rebuild();
  const resize = new ResizeObserver(rebuild);
  resize.observe(area);
  window.addEventListener('resize', rebuild);
  const mutations = new MutationObserver(() => {
    syncWidgets();
    report();
  });
  mutations.observe(board, { childList: true });

  return () => {
    observer?.disconnect();
    resize.disconnect();
    mutations.disconnect();
    window.removeEventListener('resize', rebuild);
  };
}

export function useWidgetsUnder(areaRef: RefObject<HTMLElement | null>) {
  const boardId = useDashboardCanvasSelector(
    (s) => s.activeDashboard?.id ?? null
  );
  const shownKey = useDashboardCanvasSelector((s) =>
    shownWidgetKey(s.activeDashboard)
  );
  const shownIds = useMemo(
    () => new Set(shownKey ? shownKey.split('\n') : []),
    [shownKey]
  );
  const [covered, setCovered] = useState(false);

  useEffect(() => {
    const area = areaRef.current;
    const board = boardId
      ? document.querySelector<HTMLElement>(
          `[data-board-id="${CSS.escape(boardId)}"]`
        )
      : null;
    if (!area || !board || shownIds.size === 0) return undefined;
    return watchWidgetsUnder(area, board, shownIds, setCovered);
  }, [areaRef, boardId, shownIds]);

  return covered && shownIds.size > 0;
}
