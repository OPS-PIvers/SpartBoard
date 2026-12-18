import type { MiniAppSession } from '@/types';

export const MA_CONTENT_COLLECTION = 'content';
export const MA_CONTENT_DOC = 'app';

export type MiniAppSessionContent = Pick<
  MiniAppSession,
  'appHtml' | 'appHtmlFile'
>;

export function mergeMiniAppSessionContent<T extends MiniAppSession>(
  session: T,
  content: MiniAppSessionContent | null
): T {
  if (!session.appInContent || !content) return session;
  return {
    ...session,
    appHtml: typeof content.appHtml === 'string' ? content.appHtml : '',
    ...(content.appHtmlFile ? { appHtmlFile: content.appHtmlFile } : {}),
  };
}
