export class RosterUnavailableError extends Error {
  constructor(readonly causeError: unknown) {
    super(
      `Class roster lookup unavailable: ${causeError instanceof Error ? causeError.message : String(causeError)}`
    );
    this.name = 'RosterUnavailableError';
  }
}
