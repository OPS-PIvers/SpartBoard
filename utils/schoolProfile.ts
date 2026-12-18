import type { ExtensionStatus } from '@/components/tours/web/extensionClient';

export type SchoolProfileState =
  | 'ok'
  /** Chrome, but no extension answered or the profile isn't a district one. */
  | 'wrong-profile'
  /** Not Chrome, where the extension can't run. */
  | 'other-browser';

const OTHER_CHROMIUM = /Edg(?:e|A|iOS)?\/|OPR\/|SamsungBrowser\//;

export const isDesktopChrome = (userAgent: string): boolean =>
  /Chrome\/\d+/.test(userAgent) && !OTHER_CHROMIUM.test(userAgent);

export function browserName(userAgent: string): string | null {
  if (/Edg(?:e|A|iOS)?\//.test(userAgent)) return 'Edge';
  if (/OPR\//.test(userAgent)) return 'Opera';
  if (/Firefox\/|FxiOS\//.test(userAgent)) return 'Firefox';
  if (/CriOS\/|Chrome\//.test(userAgent)) return 'Chrome';
  if (/Safari\//.test(userAgent)) return 'Safari';
  return null;
}

export function schoolProfileState(
  status: ExtensionStatus,
  userAgent: string
): SchoolProfileState {
  if (status.kind === 'ready' && status.profile === 'staff') return 'ok';
  return isDesktopChrome(userAgent) ? 'wrong-profile' : 'other-browser';
}

export async function checkSchoolProfile(
  ping: () => Promise<ExtensionStatus>,
  userAgent: string = navigator.userAgent
): Promise<SchoolProfileState> {
  let status: ExtensionStatus = { kind: 'none' };
  if (isDesktopChrome(userAgent))
    for (let i = 0; i < 2 && status.kind === 'none'; i += 1)
      status = await ping();
  return schoolProfileState(status, userAgent);
}
