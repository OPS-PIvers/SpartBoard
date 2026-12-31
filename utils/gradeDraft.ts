import type {
  PaperRubricScore,
  Rubric,
  WrittenAnswerAnnotation,
  WrittenAnswerGrade,
  WrittenAnswerRubricScore,
} from '@/types';
import {
  rubricScoresToScore,
  sumRubricScorePoints,
} from '@/utils/rubricPoints';
import {
  paperRecordedMaximum,
  recordedMaximumOf,
  type RecordedMaximum,
} from '@/utils/scaleScore';
import { sanitizeQuizResponse } from '@/utils/security';

export type Adjudication = 'none' | 'excuse' | 'blank' | 'substitute';

export interface GradeDraft {
  pointsInput: string;
  paperRestored?: boolean;
  comment: string;
  annotations: WrittenAnswerAnnotation[];
  rubricScores: WrittenAnswerRubricScore[];
  pinnedTakeIndex: number | null;
  adjudication: Adjudication;
}

export interface GradeDraftContext {
  kind: 'text' | 'media';
  captureUnavailable: boolean;
  maxPoints: number;
  rubricCriteriaCount: number;
  rubric?: Rubric;
  teacherUid: string;
  answerText: string;
  existingSnapshot?: string;
  gradedTakeIndex?: number;
  scoreless?: boolean;
  override?: boolean;
  savedGrade?: WrittenAnswerGrade;
  paperScore?: WrittenAnswerGrade['paperScore'];
  paperRubric?: PaperRubricScore;
}

export type GradeDraftError =
  | 'chooseOutcome'
  | 'noteRequired'
  | 'numericScore'
  | 'range'
  | 'emptyAnnotations';

export type BuildGradeResult =
  | { ok: true; grade: WrittenAnswerGrade }
  | { ok: false; error: GradeDraftError };

export const clampPoints = (points: number, maxPoints: number): number =>
  Math.max(0, Math.min(points, maxPoints));

export function parsePoints(input: string, maxPoints: number): number | null {
  const trimmed = input.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < 0 || parsed > maxPoints) return null;
  return parsed;
}

const rubricActive = (ctx: GradeDraftContext) =>
  ctx.rubricCriteriaCount > 0 &&
  !(ctx.kind === 'media' && ctx.captureUnavailable);

export const isClearedMark = (
  draft: GradeDraft,
  ctx: GradeDraftContext
): boolean =>
  ctx.kind === 'text' &&
  !ctx.scoreless &&
  draft.pointsInput.trim() === '' &&
  draft.comment.trim() === '' &&
  draft.annotations.length === 0 &&
  draft.rubricScores.length === 0;

export function isGradeComplete(
  draft: GradeDraft,
  ctx: GradeDraftContext
): boolean {
  if (ctx.kind === 'media' && ctx.captureUnavailable) {
    if (draft.adjudication === 'excuse' || draft.adjudication === 'blank')
      return true;
    if (draft.adjudication === 'substitute') {
      if (!draft.comment.trim()) return false;
      return (
        draft.pointsInput.trim() === '' ||
        parsePoints(draft.pointsInput, ctx.maxPoints) !== null
      );
    }
    return false;
  }
  if (ctx.scoreless) {
    return draft.comment.trim() !== '' || draft.annotations.length > 0;
  }
  if (rubricActive(ctx)) {
    return draft.rubricScores.length === ctx.rubricCriteriaCount;
  }
  return parsePoints(draft.pointsInput, ctx.maxPoints) !== null;
}

const sameLevels = (
  a: WrittenAnswerRubricScore[],
  b: WrittenAnswerRubricScore[]
): boolean =>
  a.length === b.length &&
  a.every((s) =>
    b.some(
      (o) =>
        o.criterionId === s.criterionId &&
        o.levelId === s.levelId &&
        o.points === s.points
    )
  );

function maximumFor(
  points: number,
  draft: GradeDraft,
  ctx: GradeDraftContext
): RecordedMaximum {
  if (ctx.scoreless || ctx.maxPoints <= 0) return {};
  const { savedGrade: saved, rubric } = ctx;
  const current = { pointsMax: ctx.maxPoints };
  if (!saved || saved.excused) return current;
  const fromNewLevels =
    !!rubric &&
    draft.rubricScores.length > 0 &&
    !sameLevels(draft.rubricScores, saved.rubricScores ?? []) &&
    points ===
      clampPoints(
        rubricScoresToScore(rubric, draft.rubricScores),
        ctx.maxPoints
      );
  if (fromNewLevels) return current;
  if (points === saved.pointsAwarded) return recordedMaximumOf(saved);
  if (draft.paperRestored && points === saved.paperScore?.score)
    return paperRecordedMaximum(saved.paperScore);
  return current;
}

export function buildGradeFromDraft(
  draft: GradeDraft,
  ctx: GradeDraftContext,
  now: number = Date.now()
): BuildGradeResult {
  if (ctx.kind === 'media' && ctx.captureUnavailable) {
    if (draft.adjudication === 'none')
      return { ok: false, error: 'chooseOutcome' };
    if (draft.adjudication === 'substitute' && !draft.comment.trim())
      return { ok: false, error: 'noteRequired' };
    const raw =
      draft.adjudication === 'substitute'
        ? Number(draft.pointsInput.trim() || '0')
        : 0;
    if (!Number.isFinite(raw)) return { ok: false, error: 'numericScore' };
    const awarded = clampPoints(raw, ctx.maxPoints);
    return {
      ok: true,
      grade: {
        pointsAwarded: awarded,
        ...(draft.adjudication === 'excuse'
          ? { excused: true }
          : maximumFor(awarded, draft, ctx)),
        ...(draft.adjudication === 'substitute'
          ? { overallComment: draft.comment.trim() }
          : {}),
        gradedBy: ctx.teacherUid,
        gradedAt: now,
      },
    };
  }

  const trimmed = ctx.scoreless ? '0' : draft.pointsInput.trim();
  let points: number;
  if (trimmed === '') {
    if (!rubricActive(ctx) || draft.rubricScores.length === 0)
      return { ok: false, error: 'numericScore' };
    points = clampPoints(
      ctx.rubric
        ? rubricScoresToScore(ctx.rubric, draft.rubricScores)
        : sumRubricScorePoints(draft.rubricScores),
      ctx.maxPoints
    );
  } else {
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return { ok: false, error: 'numericScore' };
    if (parsed < 0 || parsed > ctx.maxPoints)
      return { ok: false, error: 'range' };
    points = parsed;
  }
  const maximum = maximumFor(points, draft, ctx);
  const rubricScores =
    draft.rubricScores.length > 0 ? draft.rubricScores : undefined;

  if (ctx.kind === 'media') {
    const cleaned = draft.annotations.filter(
      (a) =>
        (a.comment ?? '').trim() ||
        (a.rubricCriteria?.length ?? 0) > 0 ||
        (a.bankComments?.length ?? 0) > 0
    );
    return {
      ok: true,
      grade: {
        pointsAwarded: points,
        ...maximum,
        overallComment: draft.comment.trim() || undefined,
        annotations: cleaned.length > 0 ? cleaned : undefined,
        ...(cleaned.length > 0 ? { annotationUnit: 'ms' as const } : {}),
        rubricScores,
        gradedTakeIndex: ctx.gradedTakeIndex,
        gradedBy: ctx.teacherUid,
        gradedAt: now,
      },
    };
  }

  const hasAnnotations = draft.annotations.length > 0;
  if (hasAnnotations && !ctx.existingSnapshot && !ctx.answerText.trim())
    return { ok: false, error: 'emptyAnnotations' };
  return {
    ok: true,
    grade: {
      pointsAwarded: points,
      ...maximum,
      overallComment: draft.comment.trim() || undefined,
      annotations: hasAnnotations ? draft.annotations : undefined,
      gradingSnapshot: hasAnnotations
        ? (ctx.existingSnapshot ?? sanitizeQuizResponse(ctx.answerText))
        : ctx.existingSnapshot,
      rubricScores,
      ...(ctx.override ? { override: true as const } : {}),
      ...(ctx.paperScore ? { paperScore: ctx.paperScore } : {}),
      ...(ctx.paperRubric ? { paperRubric: ctx.paperRubric } : {}),
      gradedBy: ctx.teacherUid,
      gradedAt: now,
    },
  };
}
