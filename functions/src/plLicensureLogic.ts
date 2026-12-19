import { PL_TOPICS } from './plAuthoring';

export type PlTopic = (typeof PL_TOPICS)[number];

const TIER_YEARS: Record<3 | 4, number> = { 3: 3, 4: 5 };
const CENTRAL_OFFSET_MS = 6 * 3600_000;

export interface PlLicensure {
  email: string;
  tier: 3 | 4;
  renewalDate: string;
  topicsDone: PlTopic[];
}

const isTopic = (v: unknown): v is PlTopic =>
  typeof v === 'string' && (PL_TOPICS as readonly string[]).includes(v);

export function readLicensure(data: unknown): PlLicensure | null {
  if (!data || typeof data !== 'object') return null;
  const d: Record<string, unknown> = { ...data };
  const tier = d.tier === 3 || d.tier === 4 ? d.tier : null;
  const date = typeof d.renewalDate === 'string' ? d.renewalDate : '';
  const email = typeof d.email === 'string' ? d.email.toLowerCase() : '';
  if (!tier || !email || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return {
    email,
    tier,
    renewalDate: date,
    topicsDone: Array.isArray(d.topicsDone) ? d.topicsDone.filter(isTopic) : [],
  };
}

export function renewalWindow(p: Pick<PlLicensure, 'tier' | 'renewalDate'>): {
  start: number;
  end: number;
} {
  const [y, m, d] = p.renewalDate.split('-').map(Number);
  return {
    start: Date.UTC(y - TIER_YEARS[p.tier], m - 1, d) + CENTRAL_OFFSET_MS,
    end: Date.UTC(y, m - 1, d) + CENTRAL_OFFSET_MS,
  };
}

export interface PlTopicRecord {
  completedAt: number;
  topics: readonly string[];
}

export interface PlTopicCounts {
  profiles: number;
  minGroup: number;
  hidden: boolean;
  needed: { id: PlTopic; count: number }[];
}

export function topicCounts(input: {
  profiles: readonly PlLicensure[];
  records: ReadonlyMap<string, readonly PlTopicRecord[]>;
  staff: ReadonlySet<string>;
  minGroup: number;
}): PlTopicCounts {
  const seen = new Set<string>();
  const counted = input.profiles.filter((p) => {
    if (!input.staff.has(p.email) || seen.has(p.email)) return false;
    seen.add(p.email);
    return true;
  });
  const hidden = counted.length < input.minGroup;
  const tally = new Map<PlTopic, number>(PL_TOPICS.map((t) => [t, 0]));
  if (!hidden) {
    for (const p of counted) {
      const { start, end } = renewalWindow(p);
      const covered = new Set<string>(p.topicsDone);
      for (const r of input.records.get(p.email) ?? []) {
        if (r.completedAt >= start && r.completedAt < end) {
          r.topics.forEach((t) => covered.add(t));
        }
      }
      for (const t of PL_TOPICS) {
        if (!covered.has(t)) tally.set(t, (tally.get(t) ?? 0) + 1);
      }
    }
  }
  return {
    profiles: counted.length,
    minGroup: input.minGroup,
    hidden,
    needed: hidden
      ? []
      : PL_TOPICS.map((id) => ({ id, count: tally.get(id) ?? 0 })),
  };
}
