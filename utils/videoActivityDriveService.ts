import type { VideoActivityQuestion, VideoActivityResponse } from '@/types';
import { gradeVideoActivityAnswer } from '@/utils/videoActivityGrading';
import {
  buildResultsSheetData,
  formatExportPoints,
  type BuildResultsSheetDataOptions,
  type ExportableResponse,
} from '@/utils/assignmentExportShared';

export { formatExportPoints };

type VaExportable = ExportableResponse & Pick<VideoActivityResponse, 'grading'>;

function toExportable(r: VideoActivityResponse): VaExportable {
  const completed = r.completedAt !== null;
  return {
    pin: r.pin,
    studentUid: r.studentUid,
    classPeriod: r.classPeriod,
    answers: r.answers.map((a) => ({
      questionId: a.questionId,
      answer: a.answer,
    })),
    status: completed ? 'completed' : 'in-progress',
    submittedAt: completed ? r.completedAt : null,
    tabSwitchWarnings: r.tabSwitchWarnings,
    grading: r.grading,
  };
}

export function buildVideoActivityResultsSheetData(
  responses: VideoActivityResponse[],
  questions: VideoActivityQuestion[],
  options?: BuildResultsSheetDataOptions
): { headers: string[]; dataRows: string[][] } {
  return buildResultsSheetData<VideoActivityQuestion, VaExportable>(
    responses.map(toExportable),
    questions,
    (q, answer, r) => gradeVideoActivityAnswer(q, answer, r?.grading?.[q.id]),
    options
  );
}
