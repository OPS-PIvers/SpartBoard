import {
  isCreatesAnchor,
  isDestructiveAnchor,
  isPersistsAnchor,
  isSideMenuAnchor,
} from '@/config/tourAnchors';
import { clickTargetOf, dispatchAutoClick, waitFor } from './autopilot';
import {
  findTourAnchor,
  isAnchorReachable,
  type TourAnchorScope,
} from './resolveTourAnchor';

const OPEN_WAIT_MS = 2500;

function openDepth(
  path: readonly string[],
  visible: (ref: string) => boolean
): number {
  for (let i = path.length - 1; i >= 0; i--) if (visible(path[i])) return i;
  return -1;
}

export function remainingClicks(
  path: readonly string[],
  visible: (ref: string) => boolean
): string[] | null {
  const i = openDepth(path, visible);
  return i < 0 ? null : path.slice(i);
}

type HealRoute = { path: readonly string[]; opener?: string };

function matchCount(anchor: string, scope: TourAnchorScope): number {
  let count = 0;
  findTourAnchor(
    { anchor },
    {
      ...scope,
      accept: (el) => {
        const reachable = isAnchorReachable(el);
        if (reachable) count += 1;
        return reachable;
      },
    }
  );
  return count;
}

const unambiguous = (
  routes: readonly HealRoute[],
  scope: TourAnchorScope
): HealRoute[] =>
  routes.filter((r) => !r.opener || matchCount(r.opener, scope) === 1);

const safeClicks = (clicks: readonly string[] | null): boolean =>
  !!clicks?.length &&
  !clicks.some(
    (c) => isDestructiveAnchor(c) || isPersistsAnchor(c) || isCreatesAnchor(c)
  );

export function canHeal(
  ref: string,
  routesOf: (ref: string) => readonly HealRoute[],
  scope: TourAnchorScope
): boolean {
  const visible = (anchor: string) =>
    !!findTourAnchor({ anchor }, { ...scope, accept: isAnchorReachable });
  return unambiguous(routesOf(ref), scope).some(({ path }) =>
    safeClicks(remainingClicks(path, visible))
  );
}

export async function healAnchor(
  ref: string,
  routesOf: (ref: string) => readonly HealRoute[],
  scope: TourAnchorScope,
  signal: AbortSignal
): Promise<boolean> {
  const find = (anchor: string) =>
    findTourAnchor({ anchor }, { ...scope, accept: isAnchorReachable });
  const visible = (anchor: string) => !!find(anchor);
  const routes = unambiguous(routesOf(ref), scope);
  const ordered = routes
    .map((route, i) => ({ route, i, depth: openDepth(route.path, visible) }))
    .sort(
      (a, b) =>
        b.depth - a.depth ||
        a.route.path.length - a.depth - (b.route.path.length - b.depth) ||
        a.i - b.i
    )
    .map((r) => r.route);
  for (const { path } of ordered) {
    const clicks = remainingClicks(path, visible);
    if (!clicks || !safeClicks(clicks)) continue;
    let reached = true;
    for (const [i, click] of clicks.entries()) {
      const el = find(click);
      if (!el || signal.aborted) return false;
      const next = clicks[i + 1] ?? ref;
      const sideRows = routes.flatMap((r) => {
        const at = r.path.indexOf(click);
        return at < 0
          ? []
          : r.path
              .slice(at + 1)
              .filter((a) => a !== next && isSideMenuAnchor(a));
      });
      const hidden = sideRows.filter((a) => !visible(a));
      const sideRow = () => hidden.some(visible);
      dispatchAutoClick(clickTargetOf(el));
      if (
        !(await waitFor(
          () => visible(next) || sideRow(),
          OPEN_WAIT_MS,
          signal
        )) ||
        !visible(next)
      ) {
        reached = false;
        break;
      }
    }
    if (reached) return true;
    if (signal.aborted) return false;
  }
  return false;
}
