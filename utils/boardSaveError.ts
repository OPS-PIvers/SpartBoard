// A cross-board save that didn't land on `failedIds`; the other boards saved.
export class BoardSaveError extends Error {
  constructor(
    readonly original: unknown,
    readonly failedIds: readonly string[]
  ) {
    super(original instanceof Error ? original.message : String(original));
    this.name = 'BoardSaveError';
  }
}
