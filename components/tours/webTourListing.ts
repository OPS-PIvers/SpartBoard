import type { GuidedLearningStep } from '@/types';

const MAX_STEPS = 200;

export interface WebTourListing {
  host: string | null;
  steps: number;
  crossSite: boolean;
}

const isTargeted = (s: GuidedLearningStep) =>
  !!s && typeof s.web === 'object' && s.web !== null;

const isMessage = (s: GuidedLearningStep) =>
  !!s && s.message === true && !s.web;

const urlPatternOf = (s: GuidedLearningStep | undefined): string => {
  const pattern: unknown = s?.web?.urlPattern;
  return typeof pattern === 'string' ? pattern : '';
};

const hostOfPattern = (pattern: string): string | null =>
  /^https?:\/\/([^/?#]+)/i.exec(pattern.trim())?.[1]?.toLowerCase() ?? null;

const siteOfPattern = (pattern: string): string | null => {
  const m = /^(https?):\/\/([^/?#]+)/i.exec(pattern.trim());
  if (!m) return null;
  const host = m[2].slice(m[2].lastIndexOf('@') + 1).toLowerCase();
  const defaultPort = m[1].toLowerCase() === 'https' ? ':443' : ':80';
  return host.endsWith(defaultPort) ? host.slice(0, -defaultPort.length) : host;
};

export function webTourListing(all: GuidedLearningStep[]): WebTourListing {
  const steps = all.filter((s) => isTargeted(s) || isMessage(s));
  const shown = steps.slice(0, MAX_STEPS);
  const pattern = urlPatternOf(shown.find(isTargeted));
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
