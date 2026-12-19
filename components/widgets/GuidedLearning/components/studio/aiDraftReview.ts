import type { GuidedLearningStep } from '@/types';

export function markReviewed(step: GuidedLearningStep): GuidedLearningStep {
  if (!step.aiDraft) return step;
  const { aiDraft: _aiDraft, ...rest } = step;
  return rest;
}

export function settleAiDraft(
  prev: GuidedLearningStep,
  next: GuidedLearningStep
): GuidedLearningStep {
  if (!next.aiDraft) return next;
  const edited =
    (prev.label ?? '') !== (next.label ?? '') ||
    (prev.text ?? '') !== (next.text ?? '');
  return edited ? markReviewed(next) : next;
}
