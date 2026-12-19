import type { WebStepConditions } from '@/components/tours/web/extensionProtocol';
import { matchesUrlPattern } from './urlPattern';

type Conditional = { conditions?: WebStepConditions };

export const skipsOnPage = (step: Conditional, url: string | null): boolean =>
  step.conditions?.showWhen?.kind === 'url' &&
  url !== null &&
  !matchesUrlPattern(step.conditions.showWhen.pattern, url);

export const skipsWhenMissing = (step: Conditional): boolean =>
  step.conditions?.showWhen?.kind === 'target';

export const waitsForDone = (step: Conditional): boolean =>
  !!step.conditions?.doneWhen;

export const doneOnPage = (step: Conditional, url: string): boolean =>
  step.conditions?.doneWhen?.kind === 'url' &&
  matchesUrlPattern(step.conditions.doneWhen.pattern, url);

export const doneWhenLost = (step: Conditional): boolean =>
  step.conditions?.doneWhen?.kind === 'target';
