const TOUR_PATH = '/tour/';

export const FROM_PUBLIC_LINK_PATH = '/tour/from-link';

export function parseTourPath(pathname: string): string | null {
  if (!pathname.startsWith(TOUR_PATH) || pathname === FROM_PUBLIC_LINK_PATH)
    return null;
  const id = pathname.slice(TOUR_PATH.length).split('/')[0];
  return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : null;
}

export const START_PARAM = 'start';

export function buildTourUrl(setId: string): string {
  return `${window.location.origin}${TOUR_PATH}${encodeURIComponent(setId)}`;
}

export function isTourUrl(url: string): boolean {
  const id = parseTourPath(url.slice(window.location.origin.length));
  return id !== null && url === buildTourUrl(id);
}

export function tourShortLinkCode(setId: string): string {
  return `tour-${setId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.slice(0, 32);
}

export function webTourSite(set: {
  steps: readonly { web?: { urlPattern: string } }[];
}): string | null {
  const pattern = set.steps.find((s) => s.web)?.web?.urlPattern;
  const host = pattern ? /^https:\/\/([^/?#:]+)/.exec(pattern)?.[1] : null;
  return host && !host.includes('*') ? host : null;
}

export const EDIT_WEB_TOUR_PARAM = 'edit-web-tour';
export const EDIT_WEB_TOUR_STEP_PARAM = 'step';
