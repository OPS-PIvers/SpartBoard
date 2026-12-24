import type { WritingPeerAccess } from '@/types';
import { lastFirst } from '@/utils/studentName';

export type PeerGroup = string[];

export interface PeerEdge {
  reviewerUid: string;
  authorUid: string;
}

export const PEER_GROUP_MAX = 3;

export const PEER_ACCESS_LEVELS: readonly WritingPeerAccess[] = [
  'view',
  'comment',
  'edit',
];

export function peerEdges(groups: readonly PeerGroup[]): PeerEdge[] {
  const edges: PeerEdge[] = [];
  for (const g of groups) {
    if (g.length < 2) continue;
    g.forEach((reviewerUid, i) =>
      edges.push({ reviewerUid, authorUid: g[(i + 1) % g.length] })
    );
  }
  return edges;
}

export function normalizeGroups(groups: readonly PeerGroup[]): PeerGroup[] {
  const seen = new Set<string>();
  const out: PeerGroup[] = [];
  for (const g of groups) {
    const kept = g.filter((uid) => uid && !seen.has(uid));
    kept.forEach((uid) => seen.add(uid));
    if (kept.length >= 2) out.push(kept.slice(0, PEER_GROUP_MAX));
  }
  return out;
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pairAtRandom(
  uids: readonly string[],
  keep: readonly PeerGroup[] = [],
  random: () => number = Math.random
): PeerGroup[] {
  const kept = normalizeGroups(keep);
  const taken = new Set(kept.flat());
  const rest = shuffled(
    uids.filter((u) => !taken.has(u)),
    random
  );
  const fresh: PeerGroup[] = [];
  for (let i = 0; i + 1 < rest.length; i += 2)
    fresh.push([rest[i], rest[i + 1]]);
  if (rest.length % 2 === 1) {
    const last = rest[rest.length - 1];
    if (fresh.length > 0) fresh[fresh.length - 1].push(last);
    else {
      const open = kept.find((g) => g.length < PEER_GROUP_MAX);
      if (open) open.push(last);
    }
  }
  return [...kept, ...fresh];
}

export function pairWithinClasses(
  students: readonly { uid: string; classId?: string }[],
  keep: readonly PeerGroup[] = [],
  random: () => number = Math.random
): PeerGroup[] {
  const classes = new Map<string, string[]>();
  for (const { uid, classId = '' } of students)
    classes.set(classId, [...(classes.get(classId) ?? []), uid]);
  let groups = normalizeGroups(keep);
  for (const uids of classes.values()) {
    const own = new Set(uids);
    const inClass = groups.filter((g) => g.every((u) => own.has(u)));
    const others = groups.filter((g) => !inClass.includes(g));
    const taken = new Set(others.flat());
    groups = [
      ...others,
      ...pairAtRandom(
        uids.filter((u) => !taken.has(u)),
        inClass,
        random
      ),
    ];
  }
  return groups;
}

export function pairWith(
  groups: readonly PeerGroup[],
  a: string,
  b: string
): PeerGroup[] {
  if (a === b) return normalizeGroups(groups);
  const without = unpair(groups, a);
  const target = without.find((g) => g.includes(b));
  if (target && target.length < PEER_GROUP_MAX)
    return without.map((g) => (g === target ? [...g, a] : g));
  return normalizeGroups([...unpair(without, b), [a, b]]);
}

export function unpair(groups: readonly PeerGroup[], uid: string): PeerGroup[] {
  return normalizeGroups(groups.map((g) => g.filter((u) => u !== uid)));
}

export function peerLinksFor(
  groups: readonly PeerGroup[],
  uid: string
): { reviews: string | null; reviewedBy: string | null } {
  const edges = peerEdges(groups);
  return {
    reviews: edges.find((e) => e.reviewerUid === uid)?.authorUid ?? null,
    reviewedBy: edges.find((e) => e.authorUid === uid)?.reviewerUid ?? null,
  };
}

export function peerStudentList(
  uids: readonly string[],
  names: ReadonlyMap<string, { givenName: string; familyName: string }>,
  classIdOf: (uid: string) => string | undefined = () => undefined
): { uid: string; name: string; classId?: string }[] {
  return [...new Set(uids)]
    .map((uid) => {
      const n = names.get(uid);
      const name = lastFirst(n);
      const classId = classIdOf(uid);
      return { uid, name, ...(classId ? { classId } : {}) };
    })
    .filter((s) => s.name)
    .sort((a, b) => a.name.localeCompare(b.name));
}
