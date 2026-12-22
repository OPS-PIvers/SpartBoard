import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import type {
  PlcAggregateChoiceRow,
  PlcAggregateScoreBand,
  PlcAggregateTargetRow,
  PlcAssessmentAggregate,
} from '@/types';
import { logError } from '@/utils/logError';
import { tsToMillis } from '@/utils/plc';
import { usePlcSubcollection } from '@/context/usePlcContext';
import { usePlcShownKinds } from '@/hooks/usePlcShownKinds';
import { withShownPlcKinds } from '@/utils/plcVideoResults';

const PLCS_COLLECTION = 'plcs';
const AGGREGATES_SUBCOLLECTION = 'aggregates';

interface UsePlcAggregatesResult {
  aggregates: PlcAssessmentAggregate[];
  aggregatesById: Record<string, PlcAssessmentAggregate>;
  loading: boolean;
  error: Error | null;
}

function parsePerQuestion(
  q: unknown
): PlcAssessmentAggregate['perQuestion'][number] | null {
  if (!q || typeof q !== 'object') return null;
  const rec = q as Record<string, unknown>;
  if (
    typeof rec.questionId !== 'string' ||
    typeof rec.text !== 'string' ||
    typeof rec.correctPercent !== 'number' ||
    typeof rec.points !== 'number'
  ) {
    return null;
  }
  const choiceDistribution = parseChoiceDistribution(rec.choiceDistribution);
  return {
    questionId: rec.questionId,
    text: rec.text,
    ...(rec.scoring === 'points' || rec.scoring === 'binary'
      ? { scoring: rec.scoring }
      : {}),
    correctPercent: rec.correctPercent,
    points: rec.points,
    ...optionalNumber('incorrectPercent', rec.incorrectPercent),
    ...optionalNumber('answered', rec.answered),
    ...optionalNumber('graded', rec.graded),
    ...optionalNumber('correct', rec.correct),
    ...optionalNumber('pointsEarned', rec.pointsEarned),
    ...optionalNumber('pointsPossible', rec.pointsPossible),
    ...optionalNumber('servedCount', rec.servedCount),
    ...(choiceDistribution ? { choiceDistribution } : {}),
  };
}

function optionalNumber<K extends string>(
  key: K,
  value: unknown
): Partial<Record<K, number>> {
  return typeof value === 'number' && Number.isFinite(value)
    ? ({ [key]: value } as Record<K, number>)
    : {};
}

function parseScoreDistribution(
  raw: unknown
): Pick<PlcAssessmentAggregate, 'scoreDistribution'> {
  if (!Array.isArray(raw)) return {};
  const bands: PlcAggregateScoreBand[] = [];
  for (const b of raw) {
    if (!b || typeof b !== 'object') return {};
    const rec = b as Record<string, unknown>;
    if (
      typeof rec.min !== 'number' ||
      typeof rec.max !== 'number' ||
      typeof rec.count !== 'number' ||
      !Number.isFinite(rec.count)
    ) {
      return {};
    }
    bands.push({ min: rec.min, max: rec.max, count: rec.count });
  }
  return { scoreDistribution: bands };
}

function parseChoiceDistribution(
  raw: unknown
): PlcAssessmentAggregate['perQuestion'][number]['choiceDistribution'] {
  if (!Array.isArray(raw)) return undefined;
  const rows: PlcAggregateChoiceRow[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const rec = r as Record<string, unknown>;
    if (typeof rec.label !== 'string' || typeof rec.count !== 'number')
      continue;
    rows.push({
      label: rec.label,
      count: rec.count,
      isCorrect: rec.isCorrect === true,
    });
  }
  return rows;
}

function parseContributorUids(data: Record<string, unknown>): string[] | null {
  if (Array.isArray(data.contributorUids)) {
    return data.contributorUids.every((uid) => typeof uid === 'string')
      ? data.contributorUids
      : null;
  }
  if (!Array.isArray(data.perTeacher)) return [];
  const uids: string[] = [];
  for (const row of data.perTeacher as unknown[]) {
    const uid =
      row && typeof row === 'object'
        ? (row as Record<string, unknown>).teacherUid
        : undefined;
    if (typeof uid !== 'string') return null;
    uids.push(uid);
  }
  return uids;
}

function parseTargetRows(raw: unknown): PlcAggregateTargetRow[] | null {
  if (!Array.isArray(raw)) return null;
  const rows: PlcAggregateTargetRow[] = [];
  for (const value of raw) {
    if (!value || typeof value !== 'object') return null;
    const rec = value as Record<string, unknown>;
    if (
      typeof rec.targetId !== 'string' ||
      (rec.kind !== 'standard' &&
        rec.kind !== 'plc' &&
        rec.kind !== 'personal') ||
      typeof rec.label !== 'string' ||
      !Array.isArray(rec.questionIds) ||
      !rec.questionIds.every((id) => typeof id === 'string') ||
      typeof rec.attempted !== 'number' ||
      !Number.isFinite(rec.attempted) ||
      typeof rec.correctPercent !== 'number' ||
      !Number.isFinite(rec.correctPercent) ||
      typeof rec.lowSample !== 'boolean'
    ) {
      return null;
    }
    rows.push({
      targetId: rec.targetId,
      kind: rec.kind,
      ...(typeof rec.code === 'string' && rec.code ? { code: rec.code } : {}),
      label: rec.label,
      questionIds: rec.questionIds,
      attempted: rec.attempted,
      correctPercent: rec.correctPercent,
      lowSample: rec.lowSample,
    });
  }
  return rows;
}

export function parsePlcAggregate(
  id: string,
  data: Record<string, unknown>
): PlcAssessmentAggregate | null {
  if (
    typeof data.schemaVersion !== 'number' ||
    data.schemaVersion < 1 ||
    typeof data.teacherCount !== 'number' ||
    typeof data.studentCount !== 'number' ||
    typeof data.teamAveragePercent !== 'number' ||
    !Array.isArray(data.perQuestion)
  ) {
    return null;
  }
  const perQuestion: PlcAssessmentAggregate['perQuestion'] = [];
  for (const raw of data.perQuestion as unknown[]) {
    const parsed = parsePerQuestion(raw);
    if (!parsed) return null;
    perQuestion.push(parsed);
  }
  const contributorUids = parseContributorUids(data);
  if (!contributorUids) return null;
  const perTarget =
    data.perTarget === undefined ? undefined : parseTargetRows(data.perTarget);
  if (perTarget === null) return null;
  const perStandard =
    data.perStandard === undefined
      ? undefined
      : parseTargetRows(data.perStandard);
  if (perStandard === null) return null;
  return {
    assessmentId: id,
    schemaVersion: data.schemaVersion,
    teacherCount: data.teacherCount,
    studentCount: data.studentCount,
    teamAveragePercent: data.teamAveragePercent,
    perQuestion,
    contributorUids,
    ...(perTarget ? { perTarget } : {}),
    ...(perStandard ? { perStandard } : {}),
    ranAt: tsToMillis(data.ranAt),
    ...(typeof data.title === 'string' && data.title
      ? { title: data.title }
      : {}),
    ...(data.kind === 'quiz' ||
    data.kind === 'video-activity' ||
    data.kind === 'flashcard-check'
      ? { kind: data.kind }
      : {}),
    ...optionalNumber('sessionCount', data.sessionCount),
    ...optionalNumber('scoredStudentCount', data.scoredStudentCount),
    ...parseScoreDistribution(data.scoreDistribution),
    ...optionalNumber('linkedSessionCount', data.linkedSessionCount),
    ...optionalNumber('publishedSessionCount', data.publishedSessionCount),
    ...(Array.isArray(data.computedFromSessionIds)
      ? {
          computedFromSessionIds: data.computedFromSessionIds.filter(
            (id): id is string => typeof id === 'string'
          ),
        }
      : {}),
    ...(data.alignment === 'byId' || data.alignment === 'positional'
      ? { alignment: data.alignment }
      : {}),
    ...(typeof data.alignmentWarning === 'string' && data.alignmentWarning
      ? { alignmentWarning: data.alignmentWarning }
      : {}),
  };
}

function sortAggregates(
  list: PlcAssessmentAggregate[]
): PlcAssessmentAggregate[] {
  return [...list].sort((a, b) => a.assessmentId.localeCompare(b.assessmentId));
}

function indexAggregates(
  list: PlcAssessmentAggregate[]
): Record<string, PlcAssessmentAggregate> {
  const map: Record<string, PlcAssessmentAggregate> = {};
  for (const agg of list) map[agg.assessmentId] = agg;
  return map;
}

export function usePlcAggregate(
  plcId: string | null,
  { flashcards = false }: { flashcards?: boolean } = {}
): UsePlcAggregatesResult {
  const { user } = useAuth();
  const fromProvider = usePlcSubcollection(plcId, (s) => s.aggregates);
  const [aggregates, setAggregates] = useState<PlcAssessmentAggregate[]>([]);
  const [loading, setLoading] = useState<boolean>(plcId !== null);
  const [error, setError] = useState<Error | null>(null);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setAggregates([]);
    setLoading(plcId !== null);
    setError(null);
  }

  useEffect(() => {
    if (fromProvider) return;
    if (!plcId || !user || isAuthBypass) {
      const t = setTimeout(() => {
        setAggregates([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const ref = collection(
      db,
      PLCS_COLLECTION,
      plcId,
      AGGREGATES_SUBCOLLECTION
    );
    const unsub = onSnapshot(
      ref,
      (snap) => {
        const list: PlcAssessmentAggregate[] = [];
        snap.forEach((d) => {
          const parsed = parsePlcAggregate(d.id, d.data());
          if (parsed) list.push(parsed);
        });
        setAggregates(sortAggregates(list));
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('usePlcAggregate.snapshot', err, { plcId });
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsub();
  }, [plcId, user, fromProvider]);

  const shownKinds = usePlcShownKinds(flashcards);
  const raw = fromProvider ? fromProvider.data : aggregates;
  const list = useMemo(
    () => withShownPlcKinds(raw, shownKinds),
    [raw, shownKinds]
  );
  const aggregatesById = useMemo(() => indexAggregates(list), [list]);

  return useMemo(
    () => ({
      aggregates: list,
      aggregatesById,
      loading: fromProvider ? fromProvider.loading : loading,
      error: fromProvider ? fromProvider.error : error,
    }),
    [fromProvider, list, aggregatesById, loading, error]
  );
}
