import type {
  PlcAssessmentAggregate,
  PlcCommonAssessment,
  PlcMember,
  PlcQuizEntry,
  PlcVideoActivityEntry,
  QuestionTargetTag,
} from '@/types';
import {
  countItemsByFolder,
  type HasFolderId,
} from '@/components/common/library/folderFilters';

export type AssessmentRowStatus = 'notStarted' | 'inProgress' | 'scored';

export type AssessmentListFilter =
  'all' | 'notStarted' | 'inProgress' | 'scored' | 'archived';

export interface AssessmentListRow {
  id: string;
  assessmentId: string | null;
  title: string;
  kind: 'quiz' | 'video-activity' | 'flashcard-check';
  status: AssessmentRowStatus;
  archived: boolean;
  questionCount: number | null;
  teacherCount: number;
  memberCount: number;
  studentCount: number;
  ranAt: number | null;
  syncGroupId: string;
  sourceQuizId: string | null;
  sharedByName: string | null;
  sharedAt: number | null;
  updatedAt: number;
  folderId: string | null;
  plcQuizId: string | null;
  order: number | null;
  targets: QuestionTargetTag[];
}

export function aggregateStatus(
  aggregate: PlcAssessmentAggregate | null | undefined
): AssessmentRowStatus {
  if (!aggregate) return 'notStarted';
  const linked = aggregate.linkedSessionCount;
  const scored = aggregate.scoredStudentCount;
  if (typeof linked !== 'number' || typeof scored !== 'number') {
    return aggregate.studentCount > 0 ? 'inProgress' : 'notStarted';
  }
  if (linked === 0) return 'notStarted';
  return scored > 0 ? 'scored' : 'inProgress';
}

export function hasTeamAverage(
  aggregate: PlcAssessmentAggregate | null | undefined
): boolean {
  if (!aggregate) return false;
  const scored = aggregate.scoredStudentCount;
  if (typeof scored !== 'number') return aggregate.studentCount > 0;
  return scored > 0;
}

export function teacherPoolSize(
  memberUids: readonly string[],
  aggregate: PlcAssessmentAggregate | null | undefined
): number {
  const pool = new Set(memberUids);
  for (const uid of aggregate?.contributorUids ?? []) pool.add(uid);
  return pool.size;
}

export interface BuildAssessmentRowsInput {
  assessments: PlcCommonAssessment[];
  aggregates: PlcAssessmentAggregate[];
  libraryEntries: PlcQuizEntry[];
  videoEntries?: PlcVideoActivityEntry[];
  memberUids: readonly string[];
}

const STATUS_ORDER: Record<AssessmentRowStatus, number> = {
  inProgress: 0,
  scored: 1,
  notStarted: 2,
};

function aggregateTargets(
  aggregate: PlcAssessmentAggregate | null
): QuestionTargetTag[] {
  const tags = new Map<string, QuestionTargetTag>();
  for (const row of [
    ...(aggregate?.perTarget ?? []),
    ...(aggregate?.perStandard ?? []),
  ]) {
    if (!tags.has(row.targetId)) {
      tags.set(row.targetId, {
        id: row.targetId,
        kind: row.kind,
        ...(row.code ? { code: row.code } : {}),
        label: row.label,
      });
    }
  }
  return Array.from(tags.values());
}

function sortRows(rows: AssessmentListRow[]): AssessmentListRow[] {
  return [...rows].sort((a, b) => {
    if (a.archived !== b.archived) return a.archived ? 1 : -1;
    if ((a.order === null) !== (b.order === null)) {
      return a.order === null ? -1 : 1;
    }
    if (a.order !== null && b.order !== null && a.order !== b.order) {
      return a.order - b.order;
    }
    const order = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (order !== 0) return order;
    const aTime =
      a.assessmentId === null ? (a.sharedAt ?? 0) : (a.ranAt ?? a.updatedAt);
    const bTime =
      b.assessmentId === null ? (b.sharedAt ?? 0) : (b.ranAt ?? b.updatedAt);
    if (aTime !== bTime) return bTime - aTime;
    return a.title.localeCompare(b.title);
  });
}

export function earliestBySyncGroup<
  T extends {
    syncGroupId: string;
    sharedAt: number;
    deletedAt?: number | null;
  },
>(entries: readonly T[]): Map<string, T> {
  const bySyncGroup = new Map<string, T>();
  for (const entry of entries) {
    if (entry.deletedAt != null) continue;
    const existing = bySyncGroup.get(entry.syncGroupId);
    if (!existing || entry.sharedAt < existing.sharedAt) {
      bySyncGroup.set(entry.syncGroupId, entry);
    }
  }
  return bySyncGroup;
}

export function buildAssessmentRows(
  input: BuildAssessmentRowsInput
): AssessmentListRow[] {
  const aggregateById = new Map<string, PlcAssessmentAggregate>();
  for (const agg of input.aggregates) {
    aggregateById.set(agg.assessmentId, agg);
  }
  const libraryBySyncGroup = earliestBySyncGroup(input.libraryEntries);
  const videoBySyncGroup = earliestBySyncGroup(input.videoEntries ?? []);

  const rows: AssessmentListRow[] = [];
  const coveredSyncGroups = new Set<string>();
  for (const assessment of input.assessments) {
    if (assessment.deletedAt != null) continue;
    const isQuiz = assessment.kind === 'quiz';
    if (isQuiz) coveredSyncGroups.add(assessment.syncGroupId);
    const aggregate = aggregateById.get(assessment.id) ?? null;
    const library = isQuiz
      ? (libraryBySyncGroup.get(assessment.syncGroupId) ?? null)
      : null;
    const video =
      assessment.kind === 'video-activity'
        ? videoBySyncGroup.get(assessment.syncGroupId)
        : undefined;
    const title =
      firstNonEmpty([
        assessment.title,
        aggregate?.title,
        library?.title,
        video?.title,
      ]) ?? '';
    rows.push({
      id: assessment.id,
      assessmentId: assessment.id,
      title,
      kind: assessment.kind,
      status: aggregateStatus(aggregate),
      archived: assessment.status === 'closed' || library?.archived === true,
      questionCount: library?.questionCount ?? video?.questionCount ?? null,
      teacherCount: aggregate?.teacherCount ?? 0,
      memberCount: teacherPoolSize(input.memberUids, aggregate),
      studentCount: aggregate?.studentCount ?? 0,
      ranAt: aggregate && aggregate.ranAt > 0 ? aggregate.ranAt : null,
      syncGroupId: assessment.syncGroupId,
      sourceQuizId: assessment.sourceQuizId ?? null,
      sharedByName: library?.sharedByName ?? null,
      sharedAt: library?.sharedAt ?? null,
      updatedAt: assessment.updatedAt,
      folderId: assessment.folderId ?? library?.folderId ?? null,
      plcQuizId: library?.id ?? null,
      order: assessment.order ?? library?.order ?? null,
      targets: aggregateTargets(aggregate),
    });
  }

  for (const [syncGroupId, entry] of libraryBySyncGroup) {
    if (coveredSyncGroups.has(syncGroupId)) continue;
    rows.push({
      id: `library:${syncGroupId}`,
      assessmentId: null,
      title: entry.title,
      kind: 'quiz',
      status: 'notStarted',
      archived: entry.archived === true,
      questionCount: entry.questionCount,
      teacherCount: 0,
      memberCount: input.memberUids.length,
      studentCount: 0,
      ranAt: null,
      syncGroupId,
      sourceQuizId: entry.quizId ?? null,
      sharedByName: entry.sharedByName,
      sharedAt: entry.sharedAt,
      updatedAt: 0,
      folderId: entry.folderId ?? null,
      plcQuizId: entry.id,
      order: entry.order ?? null,
      targets: [],
    });
  }

  return sortRows(rows);
}

export function reorderRows(
  all: readonly AssessmentListRow[],
  nextVisibleIds: readonly string[]
): { row: AssessmentListRow; order: number }[] {
  const visible = new Set(nextVisibleIds);
  const byId = new Map(all.map((row) => [row.id, row]));
  const queue = nextVisibleIds.filter((id) => byId.has(id));
  const next = all.map((row) => {
    if (!visible.has(row.id)) return row;
    const id = queue.shift();
    return (id !== undefined ? byId.get(id) : undefined) ?? row;
  });
  const changes: { row: AssessmentListRow; order: number }[] = [];
  next.forEach((row, index) => {
    if (row.order !== index) changes.push({ row, order: index });
  });
  return changes;
}

export function filterAssessmentRows(
  rows: AssessmentListRow[],
  filter: AssessmentListFilter,
  search: string,
  targetId: string | null = null
): AssessmentListRow[] {
  const needle = search.trim().toLowerCase();
  return rows.filter((row) => {
    if (filter === 'archived') {
      if (!row.archived) return false;
    } else {
      if (row.archived) return false;
      if (filter !== 'all' && row.status !== filter) return false;
    }
    if (needle.length > 0 && !row.title.toLowerCase().includes(needle)) {
      return false;
    }
    if (targetId && !row.targets.some((target) => target.id === targetId)) {
      return false;
    }
    return true;
  });
}

export function countRowsByFolder(
  rows: AssessmentListRow[]
): Record<string, number> {
  return countItemsByFolder(rows as (AssessmentListRow & HasFolderId)[]);
}

export function suggestedFolderNames(
  assessments: PlcCommonAssessment[]
): string[] {
  const names = new Set<string>();
  for (const a of assessments) {
    if (a.deletedAt != null || a.kind !== 'quiz') continue;
    const trimmed = a.unitLabel?.trim();
    if (trimmed) names.add(trimmed);
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

export function firstNonEmpty(
  values: Array<string | undefined>
): string | undefined {
  return values.find((v) => typeof v === 'string' && v.trim().length > 0);
}

export function formatShortDate(ms: number, locale: string): string {
  try {
    return new Date(ms).toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return new Date(ms).toLocaleDateString();
  }
}

type PerQuestion = PlcAssessmentAggregate['perQuestion'][number];

export type PlcQuestionSort = 'order' | 'missed';

export interface OrderedQuestion {
  question: PerQuestion;
  index: number;
}

export function isQuestionScored(question: PerQuestion): boolean {
  return typeof question.incorrectPercent === 'number';
}

export function sortQuestions(
  perQuestion: PerQuestion[],
  sort: PlcQuestionSort
): OrderedQuestion[] {
  const rows = perQuestion
    .map((question, index) => ({ question, index }))
    .filter(
      ({ question }) =>
        question.servedCount === undefined || question.servedCount >= 5
    );
  if (sort === 'order') return rows;
  const pctOf = (q: PerQuestion) =>
    isQuestionScored(q) ? q.correctPercent : Number.POSITIVE_INFINITY;
  return rows.sort(
    (a, b) => pctOf(a.question) - pctOf(b.question) || a.index - b.index
  );
}

export function printableTeammates(
  members: readonly PlcMember[],
  selfUid: string | undefined,
  groupParticipants: Record<string, unknown> | undefined
): PlcMember[] {
  return members.filter(
    (m) =>
      m.uid !== selfUid &&
      m.status === 'active' &&
      (m.role !== 'viewer' ||
        (!!groupParticipants &&
          Object.prototype.hasOwnProperty.call(groupParticipants, m.uid)))
  );
}
