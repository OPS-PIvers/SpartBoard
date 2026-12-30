interface LogErrorContext {
  [key: string]: string | number | boolean | null | undefined;
}

type ErrorSink = (scope: string, error: unknown) => void;

let errorSink: ErrorSink | null = null;

export function setErrorSink(sink: ErrorSink | null): void {
  errorSink = sink;
}

export function logError(
  scope: string,
  error: unknown,
  context?: LogErrorContext
): void {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  console.error(
    `[${scope}] ${message}`,
    {
      ...(context ?? {}),
      ...(stack ? { stack } : {}),
    },
    error
  );
  errorSink?.(scope, error);
}
