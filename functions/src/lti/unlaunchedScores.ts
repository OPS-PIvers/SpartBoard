import type { NrpsMember } from './nrps';
import { deriveRole } from './jwt';
import { isActiveInstructor } from './courseLinkStore';
import {
  isLinkedSectionLineItem,
  isSchoologySectionId,
  isSchoologyServiceUrl,
  schoologySectionUrls,
  type LineItem,
} from './lineItems';
import { safeErr } from '../safeLog';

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

const isActiveLearner = (m: NrpsMember): boolean =>
  (!m.status || m.status.toLowerCase() === 'active') &&
  deriveRole(m.roles) === 'student';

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

function addKey(
  out: Map<string, string>,
  ambiguous: Set<string>,
  key: string | undefined,
  sub: string
): void {
  if (!key || ambiguous.has(key)) return;
  const seen = out.get(key);
  if (seen === undefined) {
    out.set(key, sub);
  } else if (seen !== sub) {
    out.delete(key);
    ambiguous.add(key);
  }
}

async function matchLearners(
  deps: UnlaunchedDeps,
  section: UnlaunchedSection,
  members: NrpsMember[]
): Promise<Map<string, string>> {
  const learners = members.filter(isActiveLearner);
  const subUids = learners.map((m) => deps.subUid(m.userId));
  const bridged = await deps
    .bridgeUids(subUids)
    .catch(() => new Map<string, string>());
  let byEmail = new Map<string, string>();
  if (section.classlinkClassId) {
    try {
      byEmail = await deps.oneRosterUids(section.classlinkClassId);
    } catch (err) {
      console.warn('[ltiUnlaunched] class roster lookup failed:', safeErr(err));
    }
  }
  const emailCounts = new Map<string, number>();
  for (const m of learners) {
    if (m.email) emailCounts.set(m.email, (emailCounts.get(m.email) ?? 0) + 1);
  }
  const out = new Map<string, string>();
  const ambiguous = new Set<string>();
  learners.forEach((m, i) => {
    addKey(out, ambiguous, subUids[i], m.userId);
    addKey(out, ambiguous, bridged.get(subUids[i]), m.userId);
    if (m.email && emailCounts.get(m.email) === 1) {
      addKey(out, ambiguous, byEmail.get(m.email), m.userId);
    }
  });
  return out;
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
    subByUid: await matchLearners(deps, section, members),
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
