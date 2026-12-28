import type { PlcCommonAssessment } from '@/types';

export function assessmentRunDate(assessment: PlcCommonAssessment): number {
  return assessment.opensAt ?? assessment.dueAt ?? assessment.createdAt;
}
