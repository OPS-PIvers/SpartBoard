import type { MiniAppItem } from '@/types';

export const slimMiniAppCopy = (app: MiniAppItem): MiniAppItem => ({
  id: app.id,
  title: app.title,
  html: '',
  createdAt: app.createdAt,
  ...(app.collectsResults ? { collectsResults: true } : {}),
  ...(app.manifest ? { manifest: app.manifest } : {}),
  ...(app.submitCheck ? { submitCheck: app.submitCheck } : {}),
});

export const appToRun = (options: {
  app: MiniAppItem;
  slimCopiesOn: boolean;
  inShare: boolean;
  linkedShareId: string | undefined;
  ownLibrary: readonly MiniAppItem[];
}): MiniAppItem => {
  const { app, slimCopiesOn, inShare, linkedShareId, ownLibrary } = options;
  const keepSlim =
    slimCopiesOn &&
    !inShare &&
    !linkedShareId &&
    ownLibrary.some((item) => item.id === app.id);
  return keepSlim ? slimMiniAppCopy(app) : app;
};
