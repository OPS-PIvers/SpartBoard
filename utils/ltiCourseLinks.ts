import { httpsCallable, type Functions } from 'firebase/functions';

export type LtiLinkKind = 'quiz' | 'va';

export interface LinkLtiCourseArgs {
  contextId: string;
  sessionId: string;
  kind: LtiLinkKind;
  classlinkClassId?: string;
  testClassId?: string;
  classlinkOrgId?: string;
  rosterId?: string;
}

export interface SuggestLtiMatchArgs {
  contextId: string;
  sessionId: string;
  kind: LtiLinkKind;
  candidates: { classlinkClassId: string }[];
}

export interface SuggestLtiMatchResult {
  suggestion: {
    classlinkClassId: string;
    overlap: number;
    ratio: number;
  } | null;
  ambiguous?: boolean;
  reason?: string;
  sectionMemberCount?: number;
}

export async function linkLtiCourse(
  functions: Functions,
  args: LinkLtiCourseArgs
): Promise<{ ok: boolean; contextId: string } & ReplacedLinks> {
  const callable = httpsCallable<
    LinkLtiCourseArgs,
    { ok: boolean; contextId: string } & ReplacedLinks
  >(functions, 'linkLtiCourseV1');
  const { data } = await callable(args);
  return data;
}

export async function suggestLtiClassLinkMatch(
  functions: Functions,
  args: SuggestLtiMatchArgs
): Promise<SuggestLtiMatchResult> {
  const callable = httpsCallable<SuggestLtiMatchArgs, SuggestLtiMatchResult>(
    functions,
    'ltiSuggestClassLinkMatchV1'
  );
  const { data } = await callable(args);
  return data;
}

export interface LtiSectionByUrlSuggestion {
  rosterId: string;
  overlap: number;
}

export interface LtiSectionByUrlPreview {
  contextId: string;
  contextTitle: string | null;
  learnerCount: number;
  suggestions: LtiSectionByUrlSuggestion[];
  linkedRosterId: string | null;
}

export async function previewLtiSectionByUrl(
  functions: Functions,
  url: string
): Promise<LtiSectionByUrlPreview> {
  const callable = httpsCallable<{ url: string }, LtiSectionByUrlPreview>(
    functions,
    'ltiLinkSectionByUrlV1'
  );
  const { data } = await callable({ url });
  return data;
}

export async function linkLtiSectionByUrl(
  functions: Functions,
  url: string,
  rosterId: string
): Promise<LinkByUrlResult> {
  const callable = httpsCallable<
    { url: string; rosterId: string },
    LinkByUrlResult
  >(functions, 'ltiLinkSectionByUrlV1');
  const { data } = await callable({ url, rosterId });
  return data;
}

export interface ReplacedLinks {
  replaced?: string[];
  replacedIds?: string[];
}

interface LinkByUrlResult extends ReplacedLinks {
  ok: boolean;
  contextId: string;
  contextTitle: string | null;
}

export async function unlinkLtiSection(
  functions: Functions,
  contextId: string
): Promise<{ ok: boolean; contextId: string }> {
  const callable = httpsCallable<
    { contextId: string },
    { ok: boolean; contextId: string }
  >(functions, 'ltiUnlinkSectionV1');
  const { data } = await callable({ contextId });
  return data;
}

export function replacedNote(replaced: string[] | undefined): string {
  if (!replaced || replaced.length === 0) return '';
  return ` Replaced ${replaced.map((t) => `“${t}”`).join(', ')}.`;
}

export type FoundSectionStatus =
  'ready' | 'linked' | 'none' | 'not-teacher' | 'error';

export interface FoundSectionRow extends ReplacedLinks {
  rosterId: string;
  status: FoundSectionStatus;
  contextId?: string;
  contextTitle?: string | null;
  periodTitle?: string | null;
  replacesTitle?: string | null;
  movesFromRosterId?: string | null;
  error?: string;
}

export const FIND_TIMEOUT_MS = 125_000;

export async function findSchoologySections(
  functions: Functions
): Promise<FoundSectionRow[]> {
  const callable = httpsCallable<
    Record<string, never>,
    { rows: FoundSectionRow[] }
  >(functions, 'ltiFindSchoologySectionsV1', {
    timeout: FIND_TIMEOUT_MS,
  });
  const { data } = await callable({});
  return data.rows;
}

export async function linkFoundSchoologySections(
  functions: Functions,
  rosterIds: string[]
): Promise<FoundSectionRow[]> {
  const callable = httpsCallable<
    { rosterIds: string[] },
    { rows: FoundSectionRow[] }
  >(functions, 'ltiFindSchoologySectionsV1', {
    timeout: FIND_TIMEOUT_MS,
  });
  const { data } = await callable({ rosterIds });
  return data.rows;
}
