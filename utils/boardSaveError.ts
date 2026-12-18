export class BoardSaveError extends Error {
  constructor(
    readonly original: unknown,
    readonly failedIds: readonly string[]
  ) {
    super(original instanceof Error ? original.message : String(original));
    this.name = 'BoardSaveError';
  }
}
