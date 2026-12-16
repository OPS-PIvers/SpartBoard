// The All students filters: which rows pass, shared by the filter bar and the table.
import type {
  CaseloadKind,
  CaseloadNowRow,
} from '@/utils/supportStaff/caseload';
import {
  CASELOAD_STATUS_LABEL,
  caseloadClassKey,
  caseloadStatusKind,
  type CaseloadStatusKind,
} from '@/utils/supportStaff/caseloadStatus';

export interface CaseloadFilterState {
  classKey: string | null;
  kind: CaseloadKind | null;
  status: CaseloadStatusKind | null;
}

export const NO_FILTERS: CaseloadFilterState = {
  classKey: null,
  kind: null,
  status: null,
};

export const caseloadFiltered = (f: CaseloadFilterState): boolean =>
  f.classKey !== null || f.kind !== null || f.status !== null;

export const CASELOAD_STATUS_ORDER: CaseloadStatusKind[] = [
  'hand',
  'waiting',
  'paused',
  'working',
  'idle',
  'inProgress',
  'notStarted',
  'done',
];

export const caseloadStatusWord = (k: CaseloadStatusKind): string =>
  k === 'idle' ? 'Idle' : CASELOAD_STATUS_LABEL[k];

/** The rows that pass every filter. */
export const filterCaseloadRows = (
  rows: readonly CaseloadNowRow[],
  f: CaseloadFilterState,
  clock: number
): CaseloadNowRow[] =>
  rows.filter(
    (r) =>
      (f.classKey === null || caseloadClassKey(r) === f.classKey) &&
      (f.kind === null || r.kind === f.kind) &&
      (f.status === null || caseloadStatusKind(r, clock) === f.status)
  );
