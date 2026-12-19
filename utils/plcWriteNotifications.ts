export type PlcWriteFailureScope =
  'assignmentTemplate' | 'assignmentIndex' | 'assignmentStatusMirror';

export interface PlcWriteFailureDetail {
  scope: PlcWriteFailureScope;
  plcId: string;
}

export const PLC_WRITE_FAILED_EVENT = 'spartboard:plc-write-failed';

export function notifyPlcWriteFailure(detail: PlcWriteFailureDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<PlcWriteFailureDetail>(PLC_WRITE_FAILED_EVENT, { detail })
  );
}
