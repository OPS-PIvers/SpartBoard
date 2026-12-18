// The private licensure profile (docs/plans/PROFESSIONAL_LEARNING.md L19); only its owner reads or writes it.
import {
  MANDATORY_TOPICS,
  type MandatoryTopic,
} from '@/config/professionalLearningModules';
import type { LearningRecord } from '@/config/professionalLearningRecords';

/** Lives at users/{uid}/userProfile/licensure. */
export const LICENSURE_DOC_ID = 'licensure';

export type LicenseTier = 3 | 4;

/** PELSB renewal: Tier 3 needs 75 hours over 3 years, Tier 4 needs 125 over 5. */
export const TIER_RULES: Record<LicenseTier, { hours: number; years: number }> =
  {
    3: { hours: 75, years: 3 },
    4: { hours: 125, years: 5 },
  };

export const MAX_APPROVED_HOURS = 500;

export interface LicensureProfile {
  tier: LicenseTier;
  /** yyyy-mm-dd */
  renewalDate: string;
  /** Approved hours so far, copied from Keep Certified. */
  approvedHours: number;
  /** When approvedHours was last changed; later SpartBoard completions count as pending. */
  hoursUpdatedAt: number;
  topicsDone: MandatoryTopic[];
}

const TOPIC_IDS: readonly string[] = MANDATORY_TOPICS.map((t) => t.id);
const isTopic = (v: unknown): v is MandatoryTopic =>
  typeof v === 'string' && TOPIC_IDS.includes(v);

export function parseLicensure(data: unknown): LicensureProfile | null {
  if (!data || typeof data !== 'object') return null;
  const d: Record<string, unknown> = { ...data };
  const tier = d.tier === 3 || d.tier === 4 ? d.tier : null;
  const date = typeof d.renewalDate === 'string' ? d.renewalDate : '';
  if (!tier || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const hours =
    typeof d.approvedHours === 'number' && Number.isFinite(d.approvedHours)
      ? Math.min(MAX_APPROVED_HOURS, Math.max(0, d.approvedHours))
      : 0;
  return {
    tier,
    renewalDate: date,
    approvedHours: hours,
    hoursUpdatedAt: typeof d.hoursUpdatedAt === 'number' ? d.hoursUpdatedAt : 0,
    topicsDone: Array.isArray(d.topicsDone)
      ? [...new Set(d.topicsDone.filter(isTopic))]
      : [],
  };
}

/** The local midnight a yyyy-mm-dd date starts. */
const dayStart = (date: string, yearsBack = 0): number => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y - yearsBack, m - 1, d).getTime();
};

export interface LicensureStatus {
  required: number;
  approved: number;
  /** SpartBoard hours finished in this renewal window since approved hours were last updated. */
  pending: number;
  stillNeeded: number;
  /** Topics SpartBoard records cover that the profile doesn't mark done yet. */
  pendingTopics: MandatoryTopic[];
  topicsNeeded: MandatoryTopic[];
}

/** What the profile and the person's own records add up to (L19). */
export function licensureStatus(
  profile: LicensureProfile,
  records: readonly LearningRecord[]
): LicensureStatus {
  const rule = TIER_RULES[profile.tier];
  const start = dayStart(profile.renewalDate, rule.years);
  const end = dayStart(profile.renewalDate);
  const inWindow = records.filter(
    (r) => r.completedAt >= start && r.completedAt < end
  );
  const pending = inWindow
    .filter((r) => r.completedAt > profile.hoursUpdatedAt)
    .reduce((sum, r) => sum + r.hours, 0);
  const done = new Set<string>(profile.topicsDone);
  const covered = new Set(inWindow.flatMap((r) => r.topics));
  const pendingTopics = MANDATORY_TOPICS.map((t) => t.id).filter(
    (id) => !done.has(id) && covered.has(id)
  );
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    required: rule.hours,
    approved: profile.approvedHours,
    pending: round(pending),
    stillNeeded: round(
      Math.max(0, rule.hours - profile.approvedHours - pending)
    ),
    pendingTopics,
    topicsNeeded: MANDATORY_TOPICS.map((t) => t.id).filter(
      (id) => !done.has(id) && !covered.has(id)
    ),
  };
}
