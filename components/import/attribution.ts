import type { ImportAttribution } from '@/functions/src/shared/import/contract';
import type { PendingSource } from './importHandoff';

export function attributionFor(
  source: PendingSource | undefined
): ImportAttribution | undefined {
  const url = source?.sourceUrl;
  if (!source || !url || !/^https?:\/\//i.test(url)) return undefined;
  if (/^https:\/\/docs\.google\.com\/spreadsheets\//i.test(url))
    return undefined;
  return {
    sourceUrl: url,
    sourceTitle: (source.title ?? '').slice(0, 500),
    ...(source.platform ? { platform: source.platform } : {}),
    importedAt: Date.now(),
  };
}
