import { useEffect, useState } from 'react';
import { httpsCallable, type FunctionsError } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { PaperBatch, PaperSheetStimulus, Rubric } from '@/types';
import type { PaperSheetPlan } from '@/utils/paperSheetPlan';
import type { PaperTestQuestion } from '@/utils/paperTestPrint';
import { logError } from '@/utils/logError';

export interface TeammatePrintStudent {
  id: string;
  firstName: string;
  lastName: string;
}

export interface TeammatePrintRoster {
  id: string;
  name: string;
  studentCount: number;
  students: TeammatePrintStudent[];
  loadError?: string;
}

export interface TeammatePrintQuiz {
  id: string;
  title: string;
  questions: unknown[];
  stimuli?: unknown[];
  paperSheetStimuli?: PaperSheetStimulus[];
  language?: string;
}

export interface TeammatePrintBatchSummary {
  id: string;
  createdAt: number;
  sheetCount: number;
  printedByName: string | null;
}

export interface TeammatePrintContext {
  targetUid: string;
  targetName: string;
  hasCopy: boolean;
  quizId: string | null;
  driveReachable: boolean;
  contentSource: 'drive' | 'synced-group';
  quiz: TeammatePrintQuiz;
  rosters: TeammatePrintRoster[];
  existingBatches: TeammatePrintBatchSummary[];
}

export interface TeammatePrintContextRequest {
  plcId: string;
  targetUid: string;
  plcQuizId: string;
}

export interface TeammatePrintContextState {
  context: TeammatePrintContext | null;
  loading: boolean;
  error: string | null;
}

export interface TeammatePrintSelection {
  rosterId: string;
  studentIds: string[];
}

export interface CreateTeammatePaperBatchRequest {
  plcId: string;
  targetUid: string;
  plcQuizId: string;
  selections: TeammatePrintSelection[];
  spareCount: number;
  written?: boolean;
  groups?: boolean;
  blanks?: boolean;
  answersOnly?: boolean;
  boxImageQuestionIds?: string[];
}

export interface CreateTeammatePaperBatchResult {
  batch: PaperBatch;
  sheets: PaperSheetPlan[];
  quizTitle: string;
  printedForTeacherName: string;
  testPaper: (PaperTestQuestion & { questionId?: string })[];
  blankAnswers?: Record<string, string[]>;
  rubrics?: Record<string, Pick<Rubric, 'criteria'>>;
  createdCopy: boolean;
  pendingCopy: boolean;
}

export interface WithdrawTeammatePaperBatchRequest {
  plcId: string;
  targetUid: string;
  plcQuizId: string;
  batchId: string;
}

export async function fetchTeammatePrintContext(
  request: TeammatePrintContextRequest
): Promise<TeammatePrintContext> {
  const call = httpsCallable<TeammatePrintContextRequest, TeammatePrintContext>(
    functions,
    'getTeammatePrintContextV1'
  );
  return (await call(request)).data;
}

export async function createTeammatePaperBatch(
  request: CreateTeammatePaperBatchRequest
): Promise<CreateTeammatePaperBatchResult> {
  const call = httpsCallable<
    CreateTeammatePaperBatchRequest,
    CreateTeammatePaperBatchResult
  >(functions, 'createTeammatePaperBatchV1');
  return (await call(request)).data;
}

export async function withdrawTeammatePaperBatch(
  request: WithdrawTeammatePaperBatchRequest
): Promise<void> {
  const call = httpsCallable<WithdrawTeammatePaperBatchRequest, unknown>(
    functions,
    'withdrawTeammatePaperBatchV1'
  );
  await call(request);
}

interface SettledContext {
  key: string;
  context: TeammatePrintContext | null;
  error: string | null;
}

export function useTeammatePrintContext(
  plcId: string,
  plcQuizId: string,
  targetUid: string | null
): TeammatePrintContextState {
  const [settled, setSettled] = useState<SettledContext | null>(null);
  const key = `${plcId}|${plcQuizId}|${targetUid ?? ''}`;

  useEffect(() => {
    if (!targetUid) return;
    let active = true;
    fetchTeammatePrintContext({ plcId, targetUid, plcQuizId })
      .then((context) => {
        if (active) setSettled({ key, context, error: null });
      })
      .catch((err: unknown) => {
        logError('useTeammatePrintContext', err, { plcId, plcQuizId });
        if (!active) return;
        setSettled({
          key,
          context: null,
          error:
            (err as FunctionsError)?.message ??
            'Could not load that teacher\u2019s classes.',
        });
      });
    return () => {
      active = false;
    };
  }, [key, plcId, plcQuizId, targetUid]);

  const current = settled?.key === key ? settled : null;
  return {
    context: current?.context ?? null,
    error: current?.error ?? null,
    loading: targetUid !== null && current === null,
  };
}

export function buildPrintSelections(
  rosters: readonly TeammatePrintRoster[],
  selectedRosterIds: ReadonlySet<string>,
  excludedStudentIds: ReadonlySet<string>
): TeammatePrintSelection[] {
  return rosters
    .filter((r) => selectedRosterIds.has(r.id))
    .map((roster) => ({
      rosterId: roster.id,
      studentIds: roster.students
        .filter((s) => !excludedStudentIds.has(s.id))
        .map((s) => s.id),
    }));
}

export function countSelectedSheets(
  rosters: readonly TeammatePrintRoster[],
  selectedRosterIds: ReadonlySet<string>,
  excludedStudentIds: ReadonlySet<string>
): number {
  return rosters
    .filter((r) => selectedRosterIds.has(r.id))
    .reduce((total, roster) => {
      if (roster.students.length === 0) return total + roster.studentCount;
      return (
        total +
        roster.students.filter((s) => !excludedStudentIds.has(s.id)).length
      );
    }, 0);
}
