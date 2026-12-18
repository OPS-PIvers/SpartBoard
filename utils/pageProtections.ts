import type { BaseSessionOptions, FocusLevel, StudentOverride } from '@/types';

export const PAGE_PROTECTIONS_FEATURE = 'focus-sessions' as const;

export const SCHOOL_PROFILE_FEATURE = 'require-school-profile' as const;

export const schoolProfileSessionField = (
  flagOn: boolean
): Pick<BaseSessionOptions, 'requireSchoolProfile'> =>
  flagOn ? { requireSchoolProfile: true } : {};

export const FOCUS_LEVELS: readonly FocusLevel[] = [
  'monitor',
  'redirect',
  'lock',
];

export const isFocusLevel = (v: unknown): v is FocusLevel =>
  typeof v === 'string' && (FOCUS_LEVELS as readonly string[]).includes(v);

type ProtectionOptions = Pick<
  BaseSessionOptions,
  'blockCopyPaste' | 'blockPrint' | 'focusLevel'
>;

export function pageProtectionSessionFields(
  flagOn: boolean,
  options: ProtectionOptions
): Pick<BaseSessionOptions, 'blockPrint' | 'focusLevel'> {
  if (!flagOn) return {};
  return {
    blockPrint: options.blockCopyPaste === true,
    ...(isFocusLevel(options.focusLevel)
      ? { focusLevel: options.focusLevel }
      : {}),
  };
}

export function withPageProtectionGate<T extends ProtectionOptions>(
  flagOn: boolean,
  options: T
): T {
  if (flagOn)
    return { ...options, blockPrint: options.blockCopyPaste === true };
  const rest = { ...options };
  delete rest.blockCopyPaste;
  delete rest.blockPrint;
  delete rest.focusLevel;
  return rest;
}

export const sessionRequiresFullscreen = (
  o: Pick<BaseSessionOptions, 'focusLevel' | 'tabWarningsEnabled'>
): boolean => o.focusLevel === 'lock' && o.tabWarningsEnabled !== false;

export interface PageProtections {
  blockClipboard: boolean;
  blockPrint: boolean;
  fullscreen: boolean;
  schoolProfile?: boolean;
}

export const sessionRequiresSchoolProfile = (
  o: Pick<BaseSessionOptions, 'requireSchoolProfile' | 'tabWarningsEnabled'>,
  override?: Pick<StudentOverride, 'skipSchoolProfile'>
): boolean =>
  o.requireSchoolProfile === true &&
  o.tabWarningsEnabled !== false &&
  override?.skipSchoolProfile !== true;

export function effectivePageProtections(
  session: Pick<
    BaseSessionOptions,
    | 'blockCopyPaste'
    | 'blockPrint'
    | 'focusLevel'
    | 'tabWarningsEnabled'
    | 'requireSchoolProfile'
  >,
  override?: Pick<StudentOverride, 'blockCopyPaste' | 'skipSchoolProfile'>
): PageProtections {
  const forced = override?.blockCopyPaste;
  return {
    blockClipboard:
      typeof forced === 'boolean' ? forced : session.blockCopyPaste === true,
    blockPrint:
      typeof forced === 'boolean' ? forced : session.blockPrint === true,
    fullscreen: sessionRequiresFullscreen(session),
    schoolProfile: sessionRequiresSchoolProfile(session, override),
  };
}

/** Published results open only in a school Chrome profile when the work itself did; a teacher's any-browser pass still counts. */
export const resultsRequireSchoolProfile = (
  o: Pick<BaseSessionOptions, 'requireSchoolProfile' | 'tabWarningsEnabled'>,
  override?: Pick<StudentOverride, 'skipSchoolProfile'>,
  response?: { allowAnyBrowser?: boolean } | null
): boolean =>
  sessionRequiresSchoolProfile(o, override) &&
  response?.allowAnyBrowser !== true;
