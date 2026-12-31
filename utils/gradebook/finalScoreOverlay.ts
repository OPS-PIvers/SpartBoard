import { roundScore } from '@/utils/formatScore';
import {
  DEFAULT_ATTEMPT_POLICY,
  resolveFinalScore,
  type FinalScore,
  type GradeAttempt,
  type GradeIndexRow,
  type GradeState,
  type GradebookColumnConfig,
  type GradebookFlagDef,
  type GradebookKind,
  type GradebookMark,
} from '@/functions/src/shared/gradebookCore';

export interface FinalScoreOverlay {
  kind: GradebookKind;
  sessionId: string;
  ownerUid: string;
  marks: ReadonlyMap<string, GradebookMark>;
  column: GradebookColumnConfig | null;
  flagDefs: GradebookFlagDef[];
  autoFlags: boolean;
  dueAt: number | null;
  closeAt: number | null;
  attempts?: ReadonlyMap<string, readonly GradeAttempt[]>;
}

export interface LiveRawScore {
  points: number | null;
  max: number | null;
  state: GradeState;
  submittedAt: number | null;
}

export function liveRow(
  overlay: FinalScoreOverlay,
  studentUid: string,
  raw: LiveRawScore
): GradeIndexRow {
  return {
    kind: overlay.kind,
    sessionId: overlay.sessionId,
    studentUid,
    ownerUid: overlay.ownerUid,
    editorUids: [],
    rosterIds: overlay.marks.get(studentUid)?.rosterIds ?? [],
    classIds: [],
    title: '',
    rawPct:
      raw.points !== null && raw.max !== null && raw.max > 0
        ? (raw.points / raw.max) * 100
        : null,
    points: raw.points,
    max: raw.max,
    state: raw.state,
    submittedAt: raw.submittedAt,
    dueAt: overlay.dueAt,
    openAt: null,
    closeAt: overlay.closeAt,
    createdAt: 0,
    attempts: [...(overlay.attempts?.get(studentUid) ?? [])],
    targetEvidence: [],
    published: false,
    assigned: true,
    updatedAt: 0,
  };
}

export function finalScoreFor(
  overlay: FinalScoreOverlay,
  studentUid: string,
  raw: LiveRawScore,
  now: number
): FinalScore {
  return resolveFinalScore(
    liveRow(overlay, studentUid, raw),
    overlay.marks.get(studentUid) ?? null,
    overlay.column,
    { flagDefs: overlay.flagDefs, autoFlags: overlay.autoFlags, now }
  );
}

export function attemptPolicyApplies(
  overlay: FinalScoreOverlay | null,
  studentUid: string
): boolean {
  const policy = overlay?.column?.attemptPolicy ?? DEFAULT_ATTEMPT_POLICY;
  if (!overlay || policy === 'latest') return false;
  const scored = (overlay.attempts?.get(studentUid) ?? []).filter(
    (a) => a.state === 'scored'
  );
  return scored.length > 1;
}

export function overlayHasEdits(overlay: FinalScoreOverlay | null): boolean {
  if (!overlay) return false;
  if (overlay.column?.maxPointsOverride != null) return true;
  for (const uid of overlay.attempts?.keys() ?? []) {
    if (attemptPolicyApplies(overlay, uid)) return true;
  }
  for (const mark of overlay.marks.values()) {
    if (mark.override || mark.flags.length > 0) return true;
  }
  return false;
}

interface GradeEntry {
  pseudonymUid: string;
  pointsEarned: number;
}

export function applyFinalScoresToEntries<E extends GradeEntry>(
  entries: E[],
  maxPoints: number,
  overlay: FinalScoreOverlay | null,
  rawFor: (studentUid: string) => LiveRawScore | null,
  now: number
): E[] {
  if (!overlay || !overlayHasEdits(overlay)) return entries;
  let changed = false;
  const out: E[] = [];
  for (const entry of entries) {
    const raw = rawFor(entry.pseudonymUid);
    if (!raw) {
      out.push(entry);
      continue;
    }
    const final = finalScoreFor(overlay, entry.pseudonymUid, raw, now);
    if (final.status === 'excluded') {
      changed = true;
      continue;
    }
    const policyPct =
      final.source === 'raw' &&
      attemptPolicyApplies(overlay, entry.pseudonymUid) &&
      final.status === 'scored'
        ? final.pct
        : null;
    if (policyPct !== null) {
      const pointsEarned = Math.max(
        0,
        Math.min(maxPoints, roundScore((policyPct / 100) * maxPoints))
      );
      out.push({ ...entry, pointsEarned });
      changed = true;
      continue;
    }
    if (final.source === 'override' && final.pct !== null) {
      const pointsEarned = Math.max(
        0,
        Math.min(maxPoints, roundScore((final.pct / 100) * maxPoints))
      );
      out.push({ ...entry, pointsEarned });
      changed = true;
      continue;
    }
    out.push(entry);
  }
  return changed ? out : entries;
}

export function finalScoreLabel(
  final: FinalScore,
  flagName: (id: string) => string
): string {
  switch (final.status) {
    case 'scored':
      if (final.pct === null) return '';
      if (final.source === 'flag' && final.flagId) {
        return `${Math.round(final.pct)}% (${flagName(final.flagId)})`;
      }
      return `${Math.round(final.pct)}%`;
    case 'excluded':
      return 'Excused';
    case 'awaiting':
      return 'Awaiting grade';
    case 'complete':
      return 'Complete';
    default:
      return '';
  }
}

export function finalPillPct(
  final: FinalScore | null,
  policy = false
): number | null {
  if (!final || final.status !== 'scored') return null;
  if (final.source === 'raw' && !policy) return null;
  return final.pct;
}
