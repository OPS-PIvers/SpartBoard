import type {
  GuidedLearningSet,
  GuidedLearningStep,
  WebTourMessageStep,
} from '@/types';
import {
  isWebTourSet,
  type WebTourStep,
} from '@/components/widgets/GuidedLearning/utils/liveTour';

export type WebTourSequenceStep = WebTourStep | WebTourMessageStep;

export interface SiteSwitch {
  fromIndex: number;
  toIndex: number;
  host: string;
  goStepIndex: number;
}

export const isMessageStep = (
  step: GuidedLearningStep
): step is WebTourMessageStep => step.message === true && !step.web;

export const webTourSequenceOf = (
  set: Pick<GuidedLearningSet, 'surface' | 'steps'>
): WebTourSequenceStep[] =>
  isWebTourSet(set)
    ? set.steps.filter(
        (s): s is WebTourSequenceStep => !!s.web || isMessageStep(s)
      )
    : [];

export const hostOf = (urlPattern: string): string | null => {
  const m = /^(https?):\/\/([^/?#]+)/i.exec(urlPattern.trim());
  if (!m) return null;
  const host = m[2].slice(m[2].lastIndexOf('@') + 1).toLowerCase();
  const defaultPort = m[1].toLowerCase() === 'https' ? ':443' : ':80';
  return host.endsWith(defaultPort) ? host.slice(0, -defaultPort.length) : host;
};

export const switchUrlFor = (urlPattern: string): string | null => {
  const m = /^(https:\/\/)([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(
    urlPattern.trim()
  );
  if (!m || m[2].includes('*')) return null;
  const [, scheme, authority, path, query = '', hash = ''] = m;
  const origin = scheme + authority.slice(authority.lastIndexOf('@') + 1);
  const segments = path.split('/');
  const wild = segments.findIndex((seg) => seg.includes('*'));
  let url: string;
  if (wild >= 0) {
    url = origin + segments.slice(0, wild).join('/');
  } else {
    const params = query
      .slice(1)
      .split('&')
      .filter((p) => p && !p.includes('*'));
    url =
      origin +
      path +
      (params.length ? `?${params.join('&')}` : '') +
      (hash.includes('*') ? '' : hash);
  }
  try {
    return new URL(url || origin).href;
  } catch {
    return null;
  }
};

export const siteSwitchesOf = (
  steps: readonly (WebTourStep | WebTourMessageStep)[]
): SiteSwitch[] => {
  const switches: SiteSwitch[] = [];
  let prev = -1;
  steps.forEach((step, i) => {
    if (isMessageStep(step) || !step.web) return;
    if (prev >= 0) {
      const from = hostOf((steps[prev] as WebTourStep).web.urlPattern);
      const to = hostOf(step.web.urlPattern);
      if (from && to && from !== to) {
        switches.push({
          fromIndex: prev,
          toIndex: i,
          host: to,
          goStepIndex:
            i - 1 > prev && isMessageStep(steps[i - 1]) ? i - 1 : prev,
        });
      }
    }
    prev = i;
  });
  return switches;
};

export const needsCrossSite = (
  steps: readonly (WebTourStep | WebTourMessageStep)[]
): boolean => steps.some(isMessageStep) || siteSwitchesOf(steps).length > 0;

export const firstTargetedIndex = (
  steps: readonly GuidedLearningStep[]
): number => steps.findIndex((s) => !!s.web && !isMessageStep(s));
