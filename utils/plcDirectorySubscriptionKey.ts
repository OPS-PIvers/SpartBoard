export interface PlcDirectoryScope {
  shouldSubscribe: boolean;
  orgId: string | null;
  buildingId: string | null;
}

export function shouldClearPlcDirectoryOnScopeChange(
  next: PlcDirectoryScope,
  prev: PlcDirectoryScope
): boolean {
  return (
    !next.shouldSubscribe ||
    next.orgId !== prev.orgId ||
    next.buildingId !== prev.buildingId
  );
}
