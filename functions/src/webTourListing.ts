export const MAX_STEPS = 200;

export interface ListingStep {
  message?: unknown;
  web?: unknown;
}

export interface TourListing {
  host: string | null;
  steps: number;
  crossSite: boolean;
}

const urlPatternOf = (s: ListingStep): string => {
  const pattern = (s.web as { urlPattern?: unknown } | null)?.urlPattern;
  return typeof pattern === 'string' ? pattern : '';
};

export const isTargeted = (s: ListingStep): boolean =>
  !!s && typeof s.web === 'object' && !!s.web;

export const isMessage = (s: ListingStep): boolean =>
  !!s && s.message === true && !s.web;

export const playableSteps = <T extends ListingStep>(steps: unknown): T[] =>
  (Array.isArray(steps) ? (steps as T[]) : []).filter(
    (s) => isTargeted(s) || isMessage(s)
  );

const hostOfPattern = (pattern: string): string | null =>
  /^https?:\/\/([^/?#]+)/i.exec(pattern.trim())?.[1]?.toLowerCase() ?? null;

const siteOfPattern = (pattern: string): string | null => {
  const m = /^(https?):\/\/([^/?#]+)/i.exec(pattern.trim());
  if (!m) return null;
  const host = m[2].slice(m[2].lastIndexOf('@') + 1).toLowerCase();
  const defaultPort = m[1].toLowerCase() === 'https' ? ':443' : ':80';
  return host.endsWith(defaultPort) ? host.slice(0, -defaultPort.length) : host;
};

export function listingOfSteps(all: unknown): TourListing {
  const steps = playableSteps(all);
  const shown = steps.slice(0, MAX_STEPS);
  const first = shown.find(isTargeted);
  const pattern = first ? urlPatternOf(first) : '';
  const host = pattern.startsWith('https://') ? hostOfPattern(pattern) : null;
  const sites = steps
    .filter(isTargeted)
    .map((s) => siteOfPattern(urlPatternOf(s)));
  return {
    host: host && !host.includes('*') && !host.includes('@') ? host : null,
    steps: shown.length,
    crossSite:
      steps.some(isMessage) ||
      sites.some(
        (h, i) => i > 0 && !!h && !!sites[i - 1] && h !== sites[i - 1]
      ),
  };
}

export function storedListing(data: {
  publishedAt?: unknown;
  listing?: unknown;
}): TourListing | null {
  const l = data.listing as Record<string, unknown> | null | undefined;
  if (!l || typeof l !== 'object' || l.at !== data.publishedAt) return null;
  const { host, steps, crossSite } = l;
  if (host !== null && typeof host !== 'string') return null;
  if (typeof steps !== 'number' || !Number.isInteger(steps)) return null;
  if (steps < 0 || steps > MAX_STEPS || typeof crossSite !== 'boolean')
    return null;
  return { host, steps, crossSite };
}
