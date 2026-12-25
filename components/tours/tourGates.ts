import {
  isDestructiveAnchor,
  isPersistsAnchor,
  isRowWildcardRef,
  isSandboxedAnchor,
  isTourAnchorId,
  parseTourAnchorRef,
} from '@/config/tourAnchors';
import type { GuidedLearningTourBinding, TourAutopilotPolicy } from '@/types';

const isRisky = (anchor: string, inSandbox: boolean): boolean =>
  isDestructiveAnchor(anchor) ||
  (isPersistsAnchor(anchor) && !(inSandbox && isSandboxedAnchor(anchor)));

export const autopilotGate = (
  binding: Pick<GuidedLearningTourBinding, 'anchor' | 'teacherMustClick'>,
  policy: TourAutopilotPolicy,
  inSandbox = false
): 'perform' | 'confirm' | 'teacher' => {
  const fallbackOnly = !isTourAnchorId(parseTourAnchorRef(binding.anchor).id);
  if (isRowWildcardRef(binding.anchor) && isPersistsAnchor(binding.anchor))
    return 'teacher';
  const risky = isRisky(binding.anchor, inSandbox);
  if (policy === 'tour-safe')
    return fallbackOnly || risky || binding.teacherMustClick === true
      ? 'teacher'
      : 'perform';
  if (policy === 'destructive-only') {
    const leave =
      binding.teacherMustClick ??
      (fallbackOnly || isDestructiveAnchor(binding.anchor));
    return leave ? 'teacher' : 'perform';
  }
  if (fallbackOnly || binding.teacherMustClick === true) return 'teacher';
  return risky ? 'confirm' : 'perform';
};

export const replayGate = (
  binding: Pick<GuidedLearningTourBinding, 'anchor' | 'teacherMustClick'>,
  policy: TourAutopilotPolicy,
  inSandbox = false
): 'perform' | 'confirm' | 'teacher' => {
  if (!isRisky(binding.anchor, inSandbox)) return 'perform';
  const gate = autopilotGate(binding, policy, inSandbox);
  return gate === 'perform' ? 'confirm' : gate;
};

export const teacherMustClick = (
  binding: Pick<GuidedLearningTourBinding, 'anchor' | 'teacherMustClick'>,
  policy: TourAutopilotPolicy
): boolean => autopilotGate(binding, policy) === 'teacher';
