import type { PlcMember } from '@/types';

export interface MentionCandidate {
  uid: string;
  displayName: string;
  email: string;
}

export const MENTION_QUERY_RE = /(?:^|\s)@([\w.-]*)$/;

export function filterMentionCandidates(
  members: readonly PlcMember[],
  query: string,
  excludeUid: string | null
): MentionCandidate[] {
  const q = query.trim().toLowerCase();
  const pool = members
    .filter((m) => m.uid !== excludeUid)
    .map((m) => ({
      uid: m.uid,
      displayName: m.displayName || m.email || m.uid,
      email: m.email ?? '',
    }));
  if (q.length === 0) return pool.slice(0, 8);
  const starts: MentionCandidate[] = [];
  const contains: MentionCandidate[] = [];
  for (const c of pool) {
    const name = c.displayName.toLowerCase();
    const local = c.email.split('@')[0]?.toLowerCase() ?? '';
    if (name.startsWith(q) || local.startsWith(q)) {
      starts.push(c);
    } else if (name.includes(q) || c.email.toLowerCase().includes(q)) {
      contains.push(c);
    }
  }
  return [...starts, ...contains].slice(0, 8);
}

export function resolveMentions(
  body: string,
  selected: readonly MentionCandidate[]
): string[] {
  const lower = body.toLowerCase();
  const uids: string[] = [];
  const seen = new Set<string>();
  for (const c of selected) {
    if (seen.has(c.uid)) continue;
    const token = `@${c.displayName}`.toLowerCase();
    if (lower.includes(token)) {
      seen.add(c.uid);
      uids.push(c.uid);
    }
  }
  return uids;
}
