import { getLocalIsoDate } from '@/utils/localDate';

export function buildMiniAppExportFilename(now: Date = new Date()): string {
  return `spartboard-apps-${getLocalIsoDate(now)}.json`;
}
