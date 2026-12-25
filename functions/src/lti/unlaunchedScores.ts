import type { NrpsMember } from './nrps';
import { isActiveInstructor } from './courseLinkStore';
import { matchLearners } from './memberMatching';
import {
  isLinkedSectionLineItem,
  isSchoologySectionId,
  isSchoologyServiceUrl,
  schoologySectionUrls,
  type LineItem,
} from './lineItems';

export const UNLAUNCHED_SCORES_FEATURE = 'schoology-unopened-scores';

export interface UnlaunchedDeps {
  nrpsMembers: (membershipUrl: string, token: string) => Promise<NrpsMember[]>;
  listLineItems: (
    lineitemsUrl: string,
    token: string,
    filter: { resourceLinkId: string }
  ) => Promise<LineItem[]>;
  subUid: (sub: string) => string;
  bridgeUids: (subUids: string[]) => Promise<Map<string, string>>;
  oneRosterUids: (classlinkClassId: string) => Promise<Map<string, string>>;
}

export interface UnlaunchedSection {
  contextId: string;
  resourceLinkId: string;
  callerEmail: string;
  classlinkClassId: string | null;
  launchedLineitemUrls: string[];
}

export interface UnlaunchedTarget {
  lineitemUrl: string;
  subByUid: Map<string, string>;
}

export function isSectionLineItem(
  contextId: string,
  lineitemUrl: string
): boolean {
  if (!isSchoologyServiceUrl(lineitemUrl)) return false;
  if (isLinkedSectionLineItem(lineitemUrl)) return false;
  const prefix = `${new URL(schoologySectionUrls(contextId).lineitemsUrl).pathname}/`;
  const path = new URL(lineitemUrl).pathname;
  return (
    path.startsWith(prefix) && /^\d{1,20}\/?$/.test(path.slice(prefix.length))
  );
}

async function findLineItem(
  deps: UnlaunchedDeps,
  section: UnlaunchedSection,
  token: string
): Promise<string | null> {
  const { contextId, resourceLinkId } = section;
  const launched = [...new Set(section.launchedLineitemUrls)];
  if (launched.some(isLinkedSectionLineItem)) return null;
  if (launched.length > 1) return null;
  if (launched.length === 1) {
    return isSectionLineItem(contextId, launched[0]) ? launched[0] : null;
  }
  const { lineitemsUrl } = schoologySectionUrls(contextId);
  const items = await deps.listLineItems(lineitemsUrl, token, {
    resourceLinkId,
  });
  const matches = items.filter((li) => li.resourceLinkId === resourceLinkId);
  if (matches.length !== 1 || isLinkedSectionLineItem(matches[0].id)) {
    return null;
  }
  return isSectionLineItem(contextId, matches[0].id) ? matches[0].id : null;
}

async function subsByUid(
  deps: UnlaunchedDeps,
  section: UnlaunchedSection,
  members: NrpsMember[]
): Promise<Map<string, string>> {
  const { classlinkClassId } = section;
  const matched = await matchLearners(
    deps,
    members,
    async () =>
      classlinkClassId
        ? deps.oneRosterUids(classlinkClassId)
        : new Map<string, string>(),
    'ltiUnlaunched'
  );
  return new Map([...matched].map(([uid, learner]) => [uid, learner.sub]));
}

export async function resolveUnlaunchedTarget(
  deps: UnlaunchedDeps,
  section: UnlaunchedSection,
  token: string
): Promise<UnlaunchedTarget | null> {
  if (!isSchoologySectionId(section.contextId) || !section.resourceLinkId) {
    return null;
  }
  if (section.launchedLineitemUrls.some(isLinkedSectionLineItem)) return null;
  const { membershipUrl } = schoologySectionUrls(section.contextId);
  const members = await deps.nrpsMembers(membershipUrl, token);
  if (!isActiveInstructor(members, section.callerEmail)) return null;
  const lineitemUrl = await findLineItem(deps, section, token);
  if (!lineitemUrl) return null;
  return {
    lineitemUrl,
    subByUid: await subsByUid(deps, section, members),
  };
}

export const UNLAUNCHED_MIN_REMAINING_MS = 30_000;
export const UNLAUNCHED_RESOLVE_TIMEOUT_MS = 25_000;

export function hasUnlaunchedBudget(deadline: number, now: number): boolean {
  return deadline - now >= UNLAUNCHED_MIN_REMAINING_MS;
}

export async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('never-launched lookup timed out')),
      ms
    );
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}
