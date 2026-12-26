export class WallStillClosedError extends Error {
  constructor(cause: unknown) {
    super('Posts cleared but the wall is still closed', { cause });
    this.name = 'WallStillClosedError';
  }
}

export class ClassWallsNotClearedError extends Error {
  constructor(cause: unknown) {
    super('Posts cleared but class walls were not', { cause });
    this.name = 'ClassWallsNotClearedError';
  }
}
