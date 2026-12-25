import type { PlcCommonAssessment } from '@/types';
import type { MasteryBand } from '@/utils/quizTargetStats';

export const MASTERY_BAR_CLASS: Record<MasteryBand, string> = {
  proficient: 'bg-emerald-500',
  approaching: 'bg-amber-400',
  beginning: 'bg-brand-red-light',
};

export function assessmentRunDate(assessment: PlcCommonAssessment): number {
  return assessment.opensAt ?? assessment.dueAt ?? assessment.createdAt;
}
