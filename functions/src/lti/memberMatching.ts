import type { NrpsMember } from './nrps';
import { deriveRole } from './jwt';
import { safeErr } from '../safeLog';

export const isActiveLearner = (m: NrpsMember): boolean =>
  (!m.status || m.status.toLowerCase() === 'active') &&
  deriveRole(m.roles) === 'student';

export interface MatchedLearner {
  sub: string;
  subUid: string;
}

export interface LearnerMatchDeps {
  subUid: (sub: string) => string;
  bridgeUids: (subUids: string[]) => Promise<Map<string, string>>;
}

export async function matchLearners(
  deps: LearnerMatchDeps,
  members: NrpsMember[],
  uidsByUniqueEmail: () => Promise<Map<string, string>>,
  logTag: string
): Promise<Map<string, MatchedLearner>> {
  const learners = members.filter(isActiveLearner);
  const subUids = learners.map((m) => deps.subUid(m.userId));
  const bridged = await deps
    .bridgeUids(subUids)
    .catch(() => new Map<string, string>());
  let byEmail = new Map<string, string>();
  try {
    byEmail = await uidsByUniqueEmail();
  } catch (err) {
    console.warn(`[${logTag}] class roster lookup failed:`, safeErr(err));
  }
  const usersByEmail = new Map<string, Set<string>>();
  for (const m of learners) {
    if (!m.email) continue;
    const users = usersByEmail.get(m.email) ?? new Set<string>();
    usersByEmail.set(m.email, users.add(m.userId));
  }
  const out = new Map<string, MatchedLearner>();
  const ambiguous = new Set<string>();
  const claim = (key: string | undefined, learner: MatchedLearner): void => {
    if (!key || ambiguous.has(key)) return;
    const seen = out.get(key);
    if (seen === undefined) {
      out.set(key, learner);
    } else if (seen.sub !== learner.sub) {
      out.delete(key);
      ambiguous.add(key);
    }
  };
  learners.forEach((m, i) => {
    const learner = { sub: m.userId, subUid: subUids[i] };
    claim(subUids[i], learner);
    claim(bridged.get(subUids[i]), learner);
    if (m.email && usersByEmail.get(m.email)?.size === 1) {
      claim(byEmail.get(m.email), learner);
    }
  });
  return out;
}
