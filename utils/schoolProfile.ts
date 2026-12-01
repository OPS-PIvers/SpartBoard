import type { ExtensionStatus } from '@/components/tours/web/extensionClient';

/** Whether this page runs in a Chrome profile signed in with a school account, as the extension reports it. */
export type SchoolProfileState =
  /** The extension answered from a district-account profile. */
  | 'ok'
  /** Chrome, but no extension answered or the profile isn't a district one. */
  | 'wrong-profile'
  /** Not Chrome, where the extension can't run. */
  | 'other-browser';

const OTHER_CHROMIUM = /Edg(?:e|A|iOS)?\/|OPR\/|SamsungBrowser\//;

/** Desktop Chrome by its user agent; Chrome on iPhone and iPad can't run extensions. */
export const isDesktopChrome = (userAgent: string): boolean =>
  /Chrome\/\d+/.test(userAgent) && !OTHER_CHROMIUM.test(userAgent);

/** The browser's name for the cover, or null when it can't be told. */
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

/** Asks the extension which profile this is; a sleeping extension can miss the first ping. */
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
