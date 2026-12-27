import { randomInt } from 'crypto';
import {
  ClassLinkStudent,
  isBridgeablePin,
  quizPinKeySegment,
} from './classlinkShared';

export interface SyncStudent {
  id: string;
  firstName: string;
  lastName: string;
  pin: string;
  formerPins?: string[];
  formerPinsAt?: number;
  classLinkSourcedId?: string;
  email?: string;
  restrictedStudentIds?: string[];
}

export type ReconcileBlock = 'empty-upstream' | 'mass-removal';

export interface ReconcileChange {
  firstName: string;
  lastName: string;
}

export interface ReconcileResult {
  students: SyncStudent[];
  added: ReconcileChange[];
  removed: ReconcileChange[];
  matched: number;
  linked: number;
  emailBackfilled: number;
  pinsReplaced: number;
  changed: boolean;
  blocked?: ReconcileBlock;
}

export const MASS_REMOVAL_THRESHOLD = 0.5;

const normalizeNameKey = (first: string, last: string): string =>
  `${first.trim()}|${last.trim()}`.toLowerCase();

export function needsNewLinkedPin(s: SyncStudent): boolean {
  return !!s.classLinkSourcedId && !!s.pin && !isBridgeablePin(s.pin);
}

export function assignPins(
  students: SyncStudent[],
  reserved: ReadonlySet<string> = new Set()
): SyncStudent[] {
  const used = new Set<string>([...reserved].map(quizPinKeySegment));
  for (const s of students) {
    if (s.pin) used.add(quizPinKeySegment(s.pin));
    for (const pin of s.formerPins ?? []) used.add(quizPinKeySegment(pin));
  }

  let next = 1;
  const takeNextAvailablePin = (): string => {
    let candidate = String(next).padStart(2, '0');
    while (used.has(quizPinKeySegment(candidate))) {
      next += 1;
      candidate = String(next).padStart(2, '0');
    }
    used.add(quizPinKeySegment(candidate));
    next += 1;
    return candidate;
  };
  const takeRandomPin = (): string => {
    for (let tries = 0; tries < 1000; tries++) {
      const candidate = String(randomInt(1_000_000)).padStart(6, '0');
      if (!used.has(quizPinKeySegment(candidate))) {
        used.add(quizPinKeySegment(candidate));
        return candidate;
      }
    }
    return takeNextAvailablePin();
  };

  return students.map((s) => {
    if (needsNewLinkedPin(s)) {
      return {
        ...s,
        pin: takeRandomPin(),
        formerPins: [...new Set([...(s.formerPins ?? []), s.pin])],
        formerPinsAt: Date.now(),
      };
    }
    if (s.pin) return s;
    return {
      ...s,
      pin: s.classLinkSourcedId ? takeRandomPin() : takeNextAvailablePin(),
    };
  });
}

export function reconcileClassLinkStudents(
  existing: readonly SyncStudent[],
  classLinkStudents: readonly ClassLinkStudent[]
): ReconcileResult {
  const upstream = classLinkStudents.filter(
    (s): s is ClassLinkStudent & { sourcedId: string } => !!s.sourcedId
  );

  if (upstream.length === 0) {
    return {
      students: [...existing],
      added: [],
      removed: [],
      matched: 0,
      linked: 0,
      emailBackfilled: 0,
      pinsReplaced: 0,
      changed: false,
      blocked: 'empty-upstream',
    };
  }

  const result: SyncStudent[] = existing.map((s) => ({ ...s }));

  const bySourcedId = new Map<string, number>();
  result.forEach((s, i) => {
    if (s.classLinkSourcedId) bySourcedId.set(s.classLinkSourcedId, i);
  });

  const upstreamIds = new Set(upstream.map((s) => s.sourcedId));
  const byName = new Map<string, number[]>();
  result.forEach((s, i) => {
    if (s.classLinkSourcedId && upstreamIds.has(s.classLinkSourcedId)) return;
    const key = normalizeNameKey(s.firstName, s.lastName);
    const queue = byName.get(key);
    if (queue) queue.push(i);
    else byName.set(key, [i]);
  });

  const consumed = new Set<number>();
  const added: ReconcileChange[] = [];
  let matched = 0;
  let linked = 0;
  let emailBackfilled = 0;

  for (const cls of upstream) {
    const sourcedIndex = bySourcedId.get(cls.sourcedId);
    if (sourcedIndex !== undefined && !consumed.has(sourcedIndex)) {
      consumed.add(sourcedIndex);
      matched += 1;
      if (cls.email && !result[sourcedIndex].email) {
        result[sourcedIndex] = { ...result[sourcedIndex], email: cls.email };
        emailBackfilled += 1;
      }
      continue;
    }

    const key = normalizeNameKey(cls.givenName ?? '', cls.familyName ?? '');
    const queue = byName.get(key);
    let nameMatchIndex: number | undefined;
    if (queue) {
      while (queue.length > 0) {
        const candidate = queue.shift();
        if (candidate !== undefined && !consumed.has(candidate)) {
          nameMatchIndex = candidate;
          break;
        }
      }
    }
    if (nameMatchIndex !== undefined) {
      consumed.add(nameMatchIndex);
      linked += 1;
      if (cls.email && !result[nameMatchIndex].email) emailBackfilled += 1;
      result[nameMatchIndex] = {
        ...result[nameMatchIndex],
        classLinkSourcedId: cls.sourcedId,
        ...(cls.email && !result[nameMatchIndex].email
          ? { email: cls.email }
          : {}),
      };
      continue;
    }

    result.push({
      id: crypto.randomUUID(),
      firstName: cls.givenName ?? '',
      lastName: cls.familyName ?? '',
      pin: '',
      classLinkSourcedId: cls.sourcedId,
      ...(cls.email ? { email: cls.email } : {}),
    });
    added.push({
      firstName: cls.givenName ?? '',
      lastName: cls.familyName ?? '',
    });
  }

  const sisLinkedCount = existing.filter((s) => s.classLinkSourcedId).length;
  const departing = result.filter(
    (s) => s.classLinkSourcedId && !upstreamIds.has(s.classLinkSourcedId)
  );

  if (
    departing.length > 0 &&
    departing.length / sisLinkedCount > MASS_REMOVAL_THRESHOLD
  ) {
    return {
      students: [...existing],
      added: [],
      removed: [],
      matched: 0,
      linked: 0,
      emailBackfilled: 0,
      pinsReplaced: 0,
      changed: false,
      blocked: 'mass-removal',
    };
  }

  const departingIds = new Set(departing.map((s) => s.id));
  const kept = result.filter((s) => !departingIds.has(s.id));
  const pinsReplaced = kept.filter(needsNewLinkedPin).length;

  return {
    students: assignPins(
      kept,
      new Set(departing.flatMap((s) => [s.pin, ...(s.formerPins ?? [])]))
    ),
    pinsReplaced,
    added,
    removed: departing.map((s) => ({
      firstName: s.firstName,
      lastName: s.lastName,
    })),
    matched,
    linked,
    emailBackfilled,
    changed:
      added.length > 0 ||
      departing.length > 0 ||
      linked > 0 ||
      emailBackfilled > 0 ||
      pinsReplaced > 0,
  };
}
