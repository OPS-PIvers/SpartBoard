import type {
  PlcAssessmentAggregate,
  PlcAssessmentKind,
  PlcCommonAssessment,
} from '@/types';

export interface AssessmentWeakQuestion {
  questionId: string;
  text: string;
  correctPercent: number;
  points: number;
}

export interface AssessmentRunStatus {
  teacherUid: string;
  teacherName: string;
  hasRun: boolean;
}

export interface AssessmentDataCard {
  assessmentId: string;
  title: string;
  assessment: PlcCommonAssessment | null;
  isDesignated: boolean;
  kind: PlcAssessmentKind;
  syncGroupId: string;
  aggregate: PlcAssessmentAggregate;
  teamAveragePercent: number;
  teacherCount: number;
  studentCount: number;
  weakestQuestions: AssessmentWeakQuestion[];
  whoRan: AssessmentRunStatus[];
  ranCount: number;
  expectedCount: number;
  ranAt: number;
  updating: boolean;
}

export interface SharedDataTeamMember {
  uid: string;
  displayName: string;
}

export function weakestQuestions(
  perQuestion: PlcAssessmentAggregate['perQuestion'],
  limit = 3
): AssessmentWeakQuestion[] {
  return perQuestion
    .filter(
      (question) =>
        question.servedCount === undefined || question.servedCount >= 5
    )
    .sort(
      (a, b) =>
        a.correctPercent - b.correctPercent ||
        a.questionId.localeCompare(b.questionId)
    )
    .slice(0, Math.max(0, limit));
}

export function buildAssessmentCards(
  aggregates: PlcAssessmentAggregate[],
  assessments: PlcCommonAssessment[],
  members: SharedDataTeamMember[]
): AssessmentDataCard[] {
  const assessmentById = new Map<string, PlcCommonAssessment>();
  for (const a of assessments) {
    if (a.deletedAt == null) assessmentById.set(a.id, a);
  }

  const cards: AssessmentDataCard[] = aggregates.map((aggregate) => {
    const assessment = assessmentById.get(aggregate.assessmentId) ?? null;
    const isDesignated = assessment !== null;
    const kind = assessment?.kind ?? 'quiz';
    const syncGroupId = assessment?.syncGroupId ?? aggregate.assessmentId;

    const weak = weakestQuestions(aggregate.perQuestion);
    const ranUids = new Set(aggregate.contributorUids);
    const whoRan: AssessmentRunStatus[] = members
      .map((m) => ({
        teacherUid: m.uid,
        teacherName: m.displayName,
        hasRun: ranUids.has(m.uid),
      }))
      .sort(
        (a, b) =>
          Number(b.hasRun) - Number(a.hasRun) ||
          a.teacherName.localeCompare(b.teacherName)
      );

    const titleCandidates = [
      assessment?.title,
      aggregate.title,
      weak[0]?.text?.slice(0, 60),
      aggregate.perQuestion[0]?.text?.slice(0, 60),
    ];
    const title = titleCandidates.find((c) => c && c.length > 0) ?? '';

    return {
      assessmentId: aggregate.assessmentId,
      title,
      assessment,
      isDesignated,
      kind,
      syncGroupId,
      aggregate,
      teamAveragePercent: aggregate.teamAveragePercent,
      teacherCount: aggregate.teacherCount,
      studentCount: aggregate.studentCount,
      weakestQuestions: weak,
      whoRan,
      ranCount:
        members.length > 0
          ? whoRan.filter((w) => w.hasRun).length
          : ranUids.size,
      expectedCount: members.length > 0 ? whoRan.length : ranUids.size,
      ranAt: aggregate.ranAt,
      updating: aggregate.ranAt === 0,
    };
  });

  cards.sort(
    (a, b) => b.studentCount - a.studentCount || a.title.localeCompare(b.title)
  );
  return cards;
}

export function collectUnitLabels(
  assessments: PlcCommonAssessment[]
): string[] {
  const set = new Set<string>();
  for (const a of assessments) {
    if (a.deletedAt != null) continue;
    if (a.unitLabel && a.unitLabel.length > 0) set.add(a.unitLabel);
  }
  return Array.from(set).sort();
}
