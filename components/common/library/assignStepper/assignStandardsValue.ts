import type { GradebookTargetTag } from '@/utils/gradebook/gradebookCore';

/** The step's closed summary: the codes, or a count past three. */
export function formatStandardsValue(
  targets: readonly GradebookTargetTag[]
): string {
  if (targets.length === 0) return 'None';
  if (targets.length > 3) return `${targets.length} standards`;
  return targets.map((t) => t.code ?? t.label).join(', ');
}
