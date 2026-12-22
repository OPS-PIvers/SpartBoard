import type { MiniAppItem } from '@/types';

export const slimMiniAppCopy = (app: MiniAppItem): MiniAppItem => ({
  id: app.id,
  title: app.title,
  html: '',
  createdAt: app.createdAt,
});
