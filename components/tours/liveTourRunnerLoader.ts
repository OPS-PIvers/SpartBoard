type RunnerModule = typeof import('./LiveTourRunner');
let pending: Promise<RunnerModule> | null = null;

export const loadLiveTourRunner = (): Promise<RunnerModule> => {
  pending ??= import('./LiveTourRunner').catch((err: unknown) => {
    pending = null;
    throw err;
  });
  return pending;
};

export function preloadLiveTourRunner(): void {
  loadLiveTourRunner().catch(() => undefined);
}
