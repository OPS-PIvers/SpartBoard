interface LogErrorContext {
  [key: string]: string | number | boolean | null | undefined;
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
}
