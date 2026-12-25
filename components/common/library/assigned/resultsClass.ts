import { useState } from 'react';
import type { PeriodAccess } from '@/types';

interface ResultsClassPick {
  assignmentId: string;
  classKey: string | null;
}

export function useResultsClass() {
  const [pick, setPick] = useState<ResultsClassPick | null>(null);
  return {
    classOf: (assignmentId: string | null | undefined): string | null =>
      pick && pick.assignmentId === assignmentId ? pick.classKey : null,
    setClass: (assignmentId: string, classKey: string | null): void =>
      setPick({ assignmentId, classKey }),
  };
}

export function resultsClassName(
  classKey: string | null,
  run:
    | {
        classPeriodByClassId?: Record<string, string>;
        periodAccess?: Record<string, PeriodAccess>;
      }
    | null
    | undefined
): string {
  if (!classKey) return '';
  return (
    run?.classPeriodByClassId?.[classKey] ??
    run?.periodAccess?.[classKey]?.label ??
    classKey
  );
}
