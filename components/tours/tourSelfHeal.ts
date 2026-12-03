// Self-heal (LIVE_TOUR_ONE_SHOT.md D4): reopens a missing step's panel by replaying the clicks on its route.
import {
  isCreatesAnchor,
  isDestructiveAnchor,
  isPersistsAnchor,
  isSideMenuAnchor,
} from '@/config/tourAnchors';
import { dispatchAutoClick, waitFor } from './autopilot';
import {
  findTourAnchor,
  isAnchorReachable,
  type TourAnchorScope,
} from './resolveTourAnchor';

const OPEN_WAIT_MS = 2500;

/** How far along a route the screen already is: the deepest opener showing, or -1. */
function openDepth(
  path: readonly string[],
  visible: (ref: string) => boolean
): number {
  for (let i = path.length - 1; i >= 0; i--) if (visible(path[i])) return i;
  return -1;
}

/** The clicks still to make: from the deepest opener on screen to the end; null when none of the route shows. */
export function remainingClicks(
  path: readonly string[],
  visible: (ref: string) => boolean
): string[] | null {
  const i = openDepth(path, visible);
  return i < 0 ? null : path.slice(i);
}

const safeClicks = (clicks: readonly string[] | null): boolean =>
  !!clicks?.length &&
  !clicks.some(
    (c) => isDestructiveAnchor(c) || isPersistsAnchor(c) || isCreatesAnchor(c)
  );

/** Whether some route to the control can be walked from what is on screen now, so Take me back can be offered (TOURS_10X.md P5). */
export function canHeal(
  ref: string,
  routesOf: (ref: string) => readonly { path: readonly string[] }[],
  scope: TourAnchorScope
): boolean {
  const visible = (anchor: string) =>
    !!findTourAnchor({ anchor }, { ...scope, accept: isAnchorReachable });
  return routesOf(ref).some(({ path }) =>
    safeClicks(remainingClicks(path, visible))
  );
}

/** Replays the route the screen is furthest along first; true once the step's control shows. */
export async function healAnchor(
  ref: string,
  routesOf: (ref: string) => readonly { path: readonly string[] }[],
  scope: TourAnchorScope,
  signal: AbortSignal
): Promise<boolean> {
  const find = (anchor: string) =>
    findTourAnchor({ anchor }, { ...scope, accept: isAnchorReachable });
  const visible = (anchor: string) => !!find(anchor);
  const routes = routesOf(ref);
  // A side menu already open beats a route that would click its menu shut.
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
    // Openers only: a click that changes or removes something is never replayed.
    if (!clicks || !safeClicks(clicks)) continue;
    let reached = true;
    for (const [i, click] of clicks.entries()) {
      const el = find(click);
      if (!el || signal.aborted) return false;
      const next = clicks[i + 1] ?? ref;
      // A row folded into a side menu shows that menu's row instead, so another route takes over.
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
      dispatchAutoClick(el);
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
