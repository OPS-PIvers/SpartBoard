import { notScoredSectionsOf } from '@/utils/quizSections';
import { csvDataRows, withoutHeaderRow } from '@/utils/csv';
import { questionForResponse } from '@/utils/quizCalcResponse';
import { plainMathText, plainPromptText } from '@/utils/promptMath';
import {
  QuizData,
  VideoActivityData,
  QuizQuestion,
  QuizSessionSection,
  QuizQuestionType,
  QuizResponse,
  QuizTranslation,
} from '@/types';
import { gradeAnswer, paperAnswerFor } from '@/hooks/useQuizSession';
import { gradingPaperTranscript } from '@/utils/paperWritten';
import { DRIVE_APP_FOLDER } from '@/config/devProject';
import { DevProdDriveWriteError } from './devDriveWriteGuard';
import { authError } from './driveAuthErrors';
import {
  DRIVE_API_URL,
  DRIVE_UPLOAD_API_URL as UPLOAD_API_URL,
  DriveSession,
  driveQueryEscape,
  sanitizeDriveFileName,
  type DriveTokenRefresher,
} from './driveRequest';
import {
  buildResultsSheetData as buildResultsSheetDataShared,
  compareExportRowsByStudent,
  formatQuizAnswerExport,
  headersHaveAnswerColumns,
  type BuildResultsSheetDataOptions,
} from '@/utils/assignmentExportShared';
import {
  fibAnswersForResponse,
  type FibGradingContext,
} from '@/utils/quizFibAnswers';
import { computeQuestionStats } from '@/utils/quizQuestionStats';
import { applyMediaSlots, scoringGradeFor } from '@/utils/mediaGrading';
import { normalizeQuizData } from '@/utils/quizQuestionNormalize';
import { normalizeQuizTranslation } from '@/utils/quizTranslationNormalize';
import { fibKeyFromSheetCell } from '@/utils/quizFibBlanks';
import { extractGoogleSheetId } from '@/utils/googleSheetUrl';

export function makeQuizGradeFn(fibGrading?: FibGradingContext | null) {
  return (
    question: QuizQuestion,
    studentAnswer: string,
    response?: QuizResponse
  ) => {
    const manualGrade = response
      ? scoringGradeFor(response.grading, question)
      : undefined;
    const base = gradeAnswer(
      questionForResponse(question, response, fibGrading),
      studentAnswer,
      manualGrade,
      response ? fibAnswersForResponse(fibGrading, response, question.id) : [],
      gradingPaperTranscript(
        question,
        response,
        paperAnswerFor(response, question.id)
      )
    );
    return response ? applyMediaSlots(question, response, base) : base;
  };
}

const quizGradeFnWithManualGrades = makeQuizGradeFn(null);

const TRANSLATION_FETCH_TIMEOUT_MS = 15000;

const SHEETS_API_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

const COL_TIME_LIMIT = 0;
const COL_QUESTION_TEXT = 1;
const COL_QUESTION_TYPE = 2;
const COL_CORRECT_ANSWER = 3;
const COL_INCORRECT_1 = 4;
const COL_INCORRECT_4 = 7;

const QUESTION_TYPE_CODES = ['MC', 'FIB', 'MATCHING', 'ORDERING', 'MA'];
const isQuestionRow = (row: string[]): boolean =>
  QUESTION_TYPE_CODES.includes(
    (row[COL_QUESTION_TYPE] ?? '').toUpperCase().trim()
  );

const QUIZ_FOLDER_NAME = 'Quizzes';

interface DriveFileCreateResponse {
  id: string;
  name: string;
}

interface DriveFileListResponse {
  files?: { id: string; name: string }[];
}

interface SheetsValueRange {
  values?: string[][];
}

export interface PlcSheetRow {
  timestamp: string;
  teacher: string;
  classPeriod: string;
  student: string;
  pin: string;
  status: string;
  scorePercent: string;
  pointsEarned: string;
  maxPoints: string;
  warnings: string;
  submittedAt: string;
  questionAnswers: string[];
}

export class PlcSheetMissingError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = 'PlcSheetMissingError';
  }
}

const PLC_SHEET_FIXED_COLUMNS = 11;

const withoutTrailingBlanks = (
  cells: readonly (string | null | undefined)[]
): string[] => {
  const kept = cells.map((c) => c ?? '');
  while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop();
  return kept;
};

const sameCells = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((cell, i) => cell === b[i]);

export class PlcSheetSchemaMismatchError extends Error {
  constructor(
    message: string,
    public readonly existingHeaders: string[],
    public readonly expectedHeaders: string[]
  ) {
    super(message);
    this.name = 'PlcSheetSchemaMismatchError';
  }
}

export class QuizDriveService {
  private session: DriveSession;

  constructor(accessToken: string, refreshToken?: DriveTokenRefresher) {
    this.session = new DriveSession(accessToken, refreshToken);
  }

  private get authHeaders() {
    return { Authorization: `Bearer ${this.session.accessToken}` };
  }

  private get jsonHeaders() {
    return {
      Authorization: `Bearer ${this.session.accessToken}`,
      'Content-Type': 'application/json',
    };
  }

  private getQuizFolderId(): Promise<string> {
    return this.session.getOrCreateFolderPath(DRIVE_APP_FOLDER, [
      QUIZ_FOLDER_NAME,
    ]);
  }

  private async patchExisting(
    fileId: string,
    content: string
  ): Promise<boolean> {
    try {
      const res = await this.session.request(
        `${UPLOAD_API_URL}/files/${fileId}?uploadType=media`,
        {
          method: 'PATCH',
          headers: { ...this.authHeaders, 'Content-Type': 'application/json' },
          body: content,
        }
      );
      return res.ok;
    } catch (err) {
      if (err instanceof DevProdDriveWriteError) return false;
      throw err;
    }
  }

  async patchQuiz(quiz: QuizData, fileId: string): Promise<void> {
    const res = await this.session.request(
      `${UPLOAD_API_URL}/files/${fileId}?uploadType=media`,
      {
        method: 'PATCH',
        headers: { ...this.authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify(quiz, null, 2),
      }
    );
    if (!res.ok) throw new Error('Failed to upload quiz content to Drive');
  }

  async saveQuiz(
    quiz: QuizData | VideoActivityData,
    existingFileId?: string
  ): Promise<string> {
    const folderId = await this.getQuizFolderId();
    const fileName = `${sanitizeDriveFileName(quiz.title)}.${quiz.id.slice(0, 8)}.quiz.json`;
    const content = JSON.stringify(quiz, null, 2);

    if (existingFileId) {
      const updated = await this.patchExisting(existingFileId, content);
      if (updated) return existingFileId;
      // Fall through to create if update fails (e.g., file deleted from Drive)
    }

    const existingRes = await this.session.request(
      `${DRIVE_API_URL}/files?q=${encodeURIComponent(
        `name = '${driveQueryEscape(fileName)}' and '${folderId}' in parents and trashed = false`
      )}&fields=files(id)`,
      { headers: this.authHeaders }
    );
    if (existingRes.ok) {
      const existing = (await existingRes.json()) as DriveFileListResponse;
      if (existing.files && existing.files.length > 0) {
        const fileId = existing.files[0].id;
        const patchRes = await this.session.request(
          `${UPLOAD_API_URL}/files/${fileId}?uploadType=media`,
          {
            method: 'PATCH',
            headers: {
              ...this.authHeaders,
              'Content-Type': 'application/json',
            },
            body: content,
          }
        );
        if (patchRes.ok) return fileId;
        // Fall through to create a new file if the patch fails
      }
    }

    const metaRes = await this.session.request(`${DRIVE_API_URL}/files`, {
      method: 'POST',
      headers: this.jsonHeaders,
      body: JSON.stringify({
        name: fileName,
        parents: [folderId],
        mimeType: 'application/json',
      }),
    });
    if (!metaRes.ok) {
      this.session.forgetFolders();
      throw new Error('Failed to create quiz file in Drive');
    }
    const meta = (await metaRes.json()) as DriveFileCreateResponse;

    const uploadRes = await this.session.request(
      `${UPLOAD_API_URL}/files/${meta.id}?uploadType=media`,
      {
        method: 'PATCH',
        headers: { ...this.authHeaders, 'Content-Type': 'application/json' },
        body: content,
      }
    );
    if (!uploadRes.ok)
      throw new Error('Failed to upload quiz content to Drive');
    return meta.id;
  }

  async loadQuiz(fileId: string): Promise<QuizData> {
    const res = await this.session.request(
      `${DRIVE_API_URL}/files/${fileId}?alt=media`,
      {
        headers: this.authHeaders,
      }
    );
    if (!res.ok) {
      if (res.status === 404) throw new Error('Quiz file not found in Drive');
      throw new Error('Failed to download quiz from Drive');
    }
    return normalizeQuizData((await res.json()) as QuizData);
  }

  async deleteQuizFile(fileId: string): Promise<void> {
    const res = await this.session.request(`${DRIVE_API_URL}/files/${fileId}`, {
      method: 'DELETE',
      headers: this.authHeaders,
    });
    if (!res.ok && res.status !== 404) {
      throw new Error('Failed to delete quiz file from Drive');
    }
  }

  static translationFileName(
    quizId: string,
    quizTitle: string,
    locale: string
  ): string {
    return `${sanitizeDriveFileName(quizTitle)}.${quizId.slice(0, 8)}.${locale}.tr.json`;
  }

  async saveTranslation(
    quizId: string,
    quizTitle: string,
    locale: string,
    payload: QuizTranslation,
    existingFileId?: string
  ): Promise<string> {
    const folderId = await this.getQuizFolderId();
    const fileName = QuizDriveService.translationFileName(
      quizId,
      quizTitle,
      locale
    );
    const content = JSON.stringify(payload, null, 2);

    if (existingFileId) {
      const updated = await this.patchExisting(existingFileId, content);
      if (updated) return existingFileId;
    }

    const existingRes = await this.session.request(
      `${DRIVE_API_URL}/files?q=${encodeURIComponent(
        `name = '${driveQueryEscape(fileName)}' and '${folderId}' in parents and trashed = false`
      )}&fields=files(id)`,
      { headers: this.authHeaders }
    );
    if (existingRes.ok) {
      const existing = (await existingRes.json()) as DriveFileListResponse;
      if (existing.files && existing.files.length > 0) {
        const fileId = existing.files[0].id;
        const patchRes = await this.session.request(
          `${UPLOAD_API_URL}/files/${fileId}?uploadType=media`,
          {
            method: 'PATCH',
            headers: {
              ...this.authHeaders,
              'Content-Type': 'application/json',
            },
            body: content,
          }
        );
        if (patchRes.ok) return fileId;
      }
    }

    const metaRes = await this.session.request(`${DRIVE_API_URL}/files`, {
      method: 'POST',
      headers: this.jsonHeaders,
      body: JSON.stringify({
        name: fileName,
        parents: [folderId],
        mimeType: 'application/json',
      }),
    });
    if (!metaRes.ok) {
      this.session.forgetFolders();
      throw new Error('Failed to create translation file in Drive');
    }
    const meta = (await metaRes.json()) as DriveFileCreateResponse;

    const uploadRes = await this.session.request(
      `${UPLOAD_API_URL}/files/${meta.id}?uploadType=media`,
      {
        method: 'PATCH',
        headers: { ...this.authHeaders, 'Content-Type': 'application/json' },
        body: content,
      }
    );
    if (!uploadRes.ok)
      throw new Error('Failed to upload translation content to Drive');
    return meta.id;
  }

  async loadTranslation(fileId: string): Promise<QuizTranslation> {
    const res = await this.session.request(
      `${DRIVE_API_URL}/files/${fileId}?alt=media`,
      { headers: this.authHeaders },
      {
        timeoutMs: TRANSLATION_FETCH_TIMEOUT_MS,
        timeoutMessage: 'Translation download from Drive timed out',
      }
    );
    if (!res.ok) {
      if (res.status === 404)
        throw new Error('Translation file not found in Drive');
      throw new Error('Failed to download translation from Drive');
    }
    return normalizeQuizTranslation(await res.json());
  }

  async deleteTranslation(fileId: string): Promise<void> {
    const res = await this.session.request(`${DRIVE_API_URL}/files/${fileId}`, {
      method: 'DELETE',
      headers: this.authHeaders,
    });
    if (!res.ok && res.status !== 404) {
      throw new Error('Failed to delete translation file from Drive');
    }
  }

  static extractSheetId(url: string): string | null {
    return extractGoogleSheetId(url);
  }

  async importFromGoogleSheet(
    sheetId: string,
    sheetName?: string
  ): Promise<QuizQuestion[]> {
    const range = sheetName ? `${sheetName}!A:H` : 'A:H';
    const url = `${SHEETS_API_URL}/${sheetId}/values/${encodeURIComponent(range)}`;

    const res = await this.session.request(url, { headers: this.authHeaders });
    if (!res.ok) {
      if (res.status === 403) {
        throw new Error(
          'Access denied. Make sure the sheet is shared or sign in again to grant Sheets access.'
        );
      }
      if (res.status === 404) {
        throw new Error('Sheet not found. Check the URL and try again.');
      }
      throw new Error(`Failed to read Google Sheet (${res.status})`);
    }

    const data = (await res.json()) as SheetsValueRange;
    const rows = data.values ?? [];

    const questions: QuizQuestion[] = [];
    for (const row of withoutHeaderRow(rows, isQuestionRow)) {
      if (!row || row.length < 3) continue;

      const timeLimitRaw = (row[COL_TIME_LIMIT] ?? '').trim();
      const questionText = (row[COL_QUESTION_TEXT] ?? '').trim();
      const typeRaw = (row[COL_QUESTION_TYPE] ?? '').toUpperCase().trim();
      const correctAnswer = (row[COL_CORRECT_ANSWER] ?? '').trim();

      if (!questionText || !typeRaw) continue;

      const typeMap: Record<string, QuizQuestionType> = {
        MC: 'MC',
        FIB: 'FIB',
        MATCHING: 'Matching',
        ORDERING: 'Ordering',
        MA: 'MA',
      };
      const questionType: QuizQuestionType = typeMap[typeRaw] ?? 'MC';

      const incorrectAnswers: string[] = [];
      for (let c = COL_INCORRECT_1; c <= COL_INCORRECT_4; c++) {
        const val = (row[c] ?? '').trim();
        if (val) incorrectAnswers.push(val);
      }

      questions.push({
        id: crypto.randomUUID(),
        timeLimit: timeLimitRaw ? parseInt(timeLimitRaw, 10) || 0 : 0,
        text: questionText,
        type: questionType,
        correctAnswer:
          questionType === 'FIB'
            ? fibKeyFromSheetCell(questionText, correctAnswer)
            : correctAnswer,
        incorrectAnswers,
      });
    }

    if (questions.length === 0) {
      throw new Error(
        'No valid questions found. Check the sheet format: Column A=Time Limit, B=Question, C=Type (MC/FIB/Matching/Ordering/MA), D=Correct Answer, E-H=Incorrect Answers.'
      );
    }

    return questions;
  }

  static parseCSVQuestions(csvContent: string): QuizQuestion[] {
    const rows = csvDataRows(csvContent, isQuestionRow).map((r) => r.cells);

    const questions: QuizQuestion[] = [];
    const questionTypeMap: Record<string, QuizQuestionType> = {
      MC: 'MC',
      FIB: 'FIB',
      MATCHING: 'Matching',
      ORDERING: 'Ordering',
      MA: 'MA',
    };

    for (const row of rows) {
      if (!row || row.length < 3) continue;

      const timeLimitRaw = (row[COL_TIME_LIMIT] ?? '').trim();
      const questionText = (row[COL_QUESTION_TEXT] ?? '').trim();
      const typeRaw = (row[COL_QUESTION_TYPE] ?? '').toUpperCase().trim();
      const correctAnswer = (row[COL_CORRECT_ANSWER] ?? '').trim();

      if (!questionText || !typeRaw) continue;

      const questionType: QuizQuestionType = questionTypeMap[typeRaw] ?? 'MC';

      const incorrectAnswers: string[] = [];
      for (let c = COL_INCORRECT_1; c <= COL_INCORRECT_4; c++) {
        const val = (row[c] ?? '').trim();
        if (val) incorrectAnswers.push(val);
      }

      questions.push({
        id: crypto.randomUUID(),
        timeLimit: timeLimitRaw ? parseInt(timeLimitRaw, 10) || 0 : 0,
        text: questionText,
        type: questionType,
        correctAnswer:
          questionType === 'FIB'
            ? fibKeyFromSheetCell(questionText, correctAnswer)
            : correctAnswer,
        incorrectAnswers,
      });
    }

    if (questions.length === 0) {
      throw new Error(
        'No valid questions found in CSV. Expected columns: Time Limit, Question, Type (MC/FIB/Matching/Ordering/MA), Correct Answer, Incorrect 1-4.'
      );
    }

    return questions;
  }

  private buildResultsSheetData(
    responses: QuizResponse[],
    questions: QuizQuestion[],
    options?: {
      pinToName?: Record<string, string>;
      byStudentUid?: Map<string, { givenName: string; familyName: string }>;
      teacherName?: string;
      fibGrading?: FibGradingContext | null;
      paperWrittenQuestionIds?: readonly string[];
    },
    includeAnswerText = true
  ): { headers: string[]; dataRows: string[][] } {
    return buildResultsSheetDataShared<QuizQuestion, QuizResponse>(
      responses,
      questions,
      options?.fibGrading
        ? makeQuizGradeFn(options.fibGrading)
        : quizGradeFnWithManualGrades,
      includeAnswerText
        ? { ...options, formatAnswer: formatQuizAnswerExport }
        : options
    );
  }

  async regeneratePlcSheet(
    sheetUrl: string,
    responses: QuizResponse[],
    questions: QuizQuestion[],
    options?: {
      pinToName?: Record<string, string>;
      byStudentUid?: Map<string, { givenName: string; familyName: string }>;
      teacherName?: string;
      fibGrading?: FibGradingContext | null;
      paperWrittenQuestionIds?: readonly string[];
    }
  ): Promise<string> {
    const ownerName =
      (options?.teacherName?.trim() ? options.teacherName.trim() : null) ??
      'Unknown Teacher';

    const { headers: existingHeaders, rows: existingRows } =
      await this.readPlcSheet(sheetUrl);

    const preservedPeerRows: string[][] = existingRows
      .filter((r) => r.teacher !== ownerName)
      .map((r) => [
        r.timestamp,
        r.teacher,
        r.classPeriod,
        r.student,
        r.pin,
        r.status,
        r.scorePercent,
        r.pointsEarned,
        r.maxPoints,
        r.warnings,
        r.submittedAt,
        ...r.questionAnswers,
      ]);

    const includeAnswerText =
      preservedPeerRows.length === 0 ||
      headersHaveAnswerColumns(existingHeaders);
    const { headers, dataRows } = this.buildResultsSheetData(
      responses,
      questions,
      options,
      includeAnswerText
    );

    const sheetHeaders = withoutTrailingBlanks(existingHeaders);
    if (preservedPeerRows.length > 0 && !sameCells(sheetHeaders, headers)) {
      throw new PlcSheetSchemaMismatchError(
        "This PLC sheet has different columns than this quiz, so rebuilding it would put teammates' scores under the wrong headings.",
        sheetHeaders,
        headers
      );
    }

    const allRows = [...preservedPeerRows, ...dataRows].sort(
      compareExportRowsByStudent
    );

    return this.overwritePlcSheet(sheetUrl, [headers, ...allRows], {
      rows: existingRows.length + 1,
      columns: Math.max(
        existingHeaders.length,
        ...existingRows.map(
          (r) => PLC_SHEET_FIXED_COLUMNS + r.questionAnswers.length
        )
      ),
    });
  }

  async exportResultsToSheet(
    quizTitle: string,
    responses: QuizResponse[],
    questions: QuizQuestion[],
    options?: {
      pinToName?: Record<string, string>;
      byStudentUid?: Map<string, { givenName: string; familyName: string }>;
      teacherName?: string;
      plcMode?: boolean;
      plcSheetUrl?: string;
      gradeFn?: (
        question: QuizQuestion,
        studentAnswer: string,
        response?: QuizResponse
      ) => import('@/types').GradeResult;
      fibGrading?: FibGradingContext | null;
      countBlanks?: boolean;
      unshownQuestionIds?: ReadonlySet<string>;
      timeAway?: boolean;
      sections?: readonly QuizSessionSection[];
      notAskedQuestionIds?: string[];
      paperWrittenQuestionIds?: readonly string[];
      formatAnswer?: BuildResultsSheetDataOptions<
        QuizQuestion,
        QuizResponse
      >['formatAnswer'];
      extraColumn?: BuildResultsSheetDataOptions<
        QuizQuestion,
        QuizResponse
      >['extraColumn'];
      attempts?: {
        countFor: (response: QuizResponse) => string;
        everyAttempt: QuizResponse[];
      };
    }
  ): Promise<string> {
    const gradeFn =
      options?.gradeFn ??
      (options?.fibGrading
        ? makeQuizGradeFn(options.fibGrading)
        : quizGradeFnWithManualGrades);
    const includeAnswerText = !options?.gradeFn;
    const attempts = options?.plcMode ? undefined : options?.attempts;
    const rowOptions = options?.plcMode
      ? { ...options, timeAway: false, sections: undefined }
      : {
          ...options,
          attemptColumn: attempts
            ? { header: 'Attempts', cell: attempts.countFor }
            : undefined,
        };
    const buildRows = (withAnswers: boolean) =>
      buildResultsSheetDataShared<QuizQuestion, QuizResponse>(
        responses,
        questions,
        gradeFn,
        withAnswers
          ? { ...rowOptions, formatAnswer: formatQuizAnswerExport }
          : rowOptions
      );
    const { headers, dataRows } = buildRows(includeAnswerText);

    if (options?.plcMode) {
      if (!options.plcSheetUrl) {
        throw new Error(
          'No shared sheet URL configured. Please add one in Quiz settings.'
        );
      }
      const layouts = [{ headers, dataRows }];
      if (includeAnswerText) layouts.push(buildRows(false));
      return this.appendToExistingSheet(options.plcSheetUrl, layouts);
    }

    const seenStatsIds = new Set<string>();
    const dedupedQuestions = questions.filter((q) => {
      if (seenStatsIds.has(q.id)) return false;
      seenStatsIds.add(q.id);
      return true;
    });

    const countBlanks = options?.countBlanks === true;
    const statsRows: string[][] = [];
    statsRows.push([]);
    statsRows.push(['Question Analysis']);
    statsRows.push([
      'Question',
      'Type',
      'Points',
      'Correct Answer',
      '# Correct',
      '# Answered',
      ...(countBlanks ? ['# No answer'] : []),
      '% Correct',
      'Avg %',
    ]);
    const statsMap = computeQuestionStats(
      dedupedQuestions,
      responses,
      (q, answer, r) => gradeFn(q, answer, r),
      countBlanks ? 'zero' : 'skip',
      options?.unshownQuestionIds
    );

    const notScored = new Set(
      notScoredSectionsOf(options?.sections).flatMap((s) => s.questionIds)
    );
    for (const q of dedupedQuestions) {
      const stats = statsMap.get(q.id);
      if (notScored.has(q.id)) {
        const answered = responses.filter((r) =>
          r.answers.some((a) => a.questionId === q.id && !a.unresponded)
        ).length;
        statsRows.push([
          plainPromptText(q.text).substring(0, 60),
          q.type,
          'Not scored',
          '',
          '',
          String(answered),
          ...(countBlanks ? [''] : []),
          '',
          '',
        ]);
        continue;
      }
      const isAuto = !stats || stats.manualTotal === 0;
      const correctPct =
        stats && stats.autoTotal > 0
          ? Math.round((stats.correct / stats.autoTotal) * 100)
          : 0;
      const avgPct = stats?.averagePct ?? (isAuto ? correctPct : null);
      statsRows.push([
        plainPromptText(q.text).substring(0, 60),
        q.type,
        String(q.points ?? 1),
        plainMathText(
          formatQuizAnswerExport(q, { answer: q.correctAnswer })
        ).substring(0, 40),
        isAuto ? String(stats?.correct ?? 0) : '',
        String(stats?.answered ?? 0),
        ...(countBlanks ? [String(stats?.noAnswer ?? 0)] : []),
        isAuto ? `${correctPct}%` : '',
        avgPct === null ? '' : `${avgPct}%`,
      ]);
    }

    const allRows = [headers, ...dataRows, ...statsRows];
    const toRowData = (rows: string[][]) =>
      rows.map((row) => ({
        values: row.map((cell) => ({
          userEnteredValue: { stringValue: cell },
        })),
      }));
    const everyAttempt = attempts
      ? buildResultsSheetDataShared<QuizQuestion, QuizResponse>(
          attempts.everyAttempt,
          questions,
          gradeFn,
          {
            ...rowOptions,
            ...(includeAnswerText
              ? { formatAnswer: formatQuizAnswerExport }
              : {}),
            attemptColumn: {
              header: 'Attempt',
              cell: (r) => String(r.completedAttempts ?? 1),
            },
          }
        )
      : null;

    const createRes = await this.session.request(SHEETS_API_URL, {
      method: 'POST',
      headers: this.jsonHeaders,
      body: JSON.stringify({
        properties: { title: `${quizTitle} – Results` },
        sheets: [
          {
            properties: { title: 'Results' },
            data: [
              { startRow: 0, startColumn: 0, rowData: toRowData(allRows) },
            ],
          },
          ...(everyAttempt
            ? [
                {
                  properties: { title: 'Every attempt' },
                  data: [
                    {
                      startRow: 0,
                      startColumn: 0,
                      rowData: toRowData([
                        everyAttempt.headers,
                        ...everyAttempt.dataRows,
                      ]),
                    },
                  ],
                },
              ]
            : []),
        ],
      }),
    });

    if (!createRes.ok) {
      const err = await createRes.text();
      console.error('Sheets create error:', err);
      throw new Error('Failed to create results spreadsheet');
    }

    const sheet = (await createRes.json()) as { spreadsheetUrl: string };
    return sheet.spreadsheetUrl;
  }

  async readPlcSheet(sheetUrl: string): Promise<{
    headers: string[];
    rows: PlcSheetRow[];
  }> {
    const spreadsheetId = QuizDriveService.extractSheetId(sheetUrl);
    if (!spreadsheetId) throw new Error('Invalid Google Sheets URL');

    let sheetTitle = 'Sheet1';
    try {
      const metaRes = await this.session.request(
        `${SHEETS_API_URL}/${spreadsheetId}?fields=sheets.properties.title`,
        { headers: this.authHeaders }
      );
      if (metaRes.ok) {
        const meta = (await metaRes.json()) as {
          sheets?: { properties?: { title?: string } }[];
        };
        const firstTitle = meta.sheets?.[0]?.properties?.title;
        if (firstTitle) sheetTitle = firstTitle;
      }
    } catch {
      // Fall back to 'Sheet1' if metadata lookup fails — the read below
      // will surface a clearer error if even that range is unreachable.
    }

    const encodedTitle = encodeURIComponent(sheetTitle);
    const res = await this.session.request(
      `${SHEETS_API_URL}/${spreadsheetId}/values/${encodedTitle}`,
      { headers: this.authHeaders }
    );

    if (!res.ok) {
      if (res.status === 404 || res.status === 403) {
        throw new PlcSheetMissingError(
          'Shared PLC sheet is missing or inaccessible.',
          res.status
        );
      }
      const err = await res.text();
      console.error('PLC sheet read error:', err);
      throw new Error(
        'Failed to read the shared PLC sheet. Check that the URL is correct and the sheet is shared with you.'
      );
    }

    const data = (await res.json()) as SheetsValueRange;
    const rows = data.values ?? [];
    if (rows.length === 0) return { headers: [], rows: [] };

    const headers = rows[0] ?? [];
    const dataRows: PlcSheetRow[] = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      dataRows.push({
        timestamp: r[0] ?? '',
        teacher: r[1] ?? '',
        classPeriod: r[2] ?? '',
        student: r[3] ?? '',
        pin: r[4] ?? '',
        status: r[5] ?? '',
        scorePercent: r[6] ?? '',
        pointsEarned: r[7] ?? '',
        maxPoints: r[8] ?? '',
        warnings: r[9] ?? '',
        submittedAt: r[10] ?? '',
        questionAnswers: r.slice(PLC_SHEET_FIXED_COLUMNS).map((c) => c ?? ''),
      });
    }

    return { headers, rows: dataRows };
  }

  private async overwritePlcSheet(
    sheetUrl: string,
    rows: string[][],
    previous: { rows: number; columns: number }
  ): Promise<string> {
    const spreadsheetId = QuizDriveService.extractSheetId(sheetUrl);
    if (!spreadsheetId) throw new Error('Invalid Google Sheets URL');

    let sheetTitle = 'Sheet1';
    try {
      const metaRes = await this.session.request(
        `${SHEETS_API_URL}/${spreadsheetId}?fields=sheets.properties.title`,
        { headers: this.authHeaders }
      );
      if (metaRes.ok) {
        const meta = (await metaRes.json()) as {
          sheets?: { properties?: { title?: string } }[];
        };
        const firstTitle = meta.sheets?.[0]?.properties?.title;
        if (firstTitle) sheetTitle = firstTitle;
      }
    } catch {
      // Fall back to 'Sheet1' if metadata lookup fails.
    }

    const encodedTitle = encodeURIComponent(sheetTitle);

    const width = Math.max(previous.columns, ...rows.map((r) => r.length));
    const height = Math.max(previous.rows, rows.length);
    const allRows = Array.from({ length: height }, (_, row) =>
      Array.from({ length: width }, (_, column) => rows[row]?.[column] ?? '')
    );
    const writeRes = await this.session.request(
      `${SHEETS_API_URL}/${spreadsheetId}/values/${encodedTitle}!A1?valueInputOption=RAW`,
      {
        method: 'PUT',
        headers: this.jsonHeaders,
        body: JSON.stringify({ values: allRows }),
      }
    );
    if (!writeRes.ok) {
      if (writeRes.status === 404 || writeRes.status === 403) {
        throw new PlcSheetMissingError(
          'Shared PLC sheet is missing or inaccessible.',
          writeRes.status
        );
      }
      const err = await writeRes.text();
      console.error('PLC sheet rewrite error:', err);
      throw new Error('Failed to rewrite the shared PLC sheet.');
    }

    return `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;
  }

  private async appendToExistingSheet(
    sheetUrl: string,
    layouts: { headers: string[]; dataRows: string[][] }[]
  ): Promise<string> {
    const { headers } = layouts[0];
    const spreadsheetId = QuizDriveService.extractSheetId(sheetUrl);
    if (!spreadsheetId) throw new Error('Invalid Google Sheets URL');

    let sheetTitle = 'Sheet1';
    try {
      const metaRes = await this.session.request(
        `${SHEETS_API_URL}/${spreadsheetId}?fields=sheets.properties.title`,
        { headers: this.authHeaders }
      );
      if (metaRes.ok) {
        const meta = (await metaRes.json()) as {
          sheets?: { properties?: { title?: string } }[];
        };
        const firstTitle = meta.sheets?.[0]?.properties?.title;
        if (firstTitle) sheetTitle = firstTitle;
      }
    } catch {
      // Fall back to 'Sheet1' if metadata lookup fails
    }

    const encodedTitle = encodeURIComponent(sheetTitle);

    const checkRes = await this.session.request(
      `${SHEETS_API_URL}/${spreadsheetId}/values/${encodedTitle}!1:1`,
      { headers: this.authHeaders }
    );

    if (!checkRes.ok) {
      const err = await checkRes.text();
      console.error('Sheets read error:', err);
      if (checkRes.status === 404 || checkRes.status === 403) {
        throw new PlcSheetMissingError(
          'Shared PLC sheet is missing or inaccessible.',
          checkRes.status
        );
      }
      throw new Error(
        'Failed to access the shared sheet. Check that the URL is correct and the sheet is shared with you.'
      );
    }

    const checkData = (await checkRes.json()) as {
      values?: (string | null | undefined)[][];
    };
    const existingHeaderRow = checkData.values?.[0] ?? [];

    const trimmed = withoutTrailingBlanks(existingHeaderRow);
    const sheetIsEmpty = trimmed.length === 0;

    let layout = layouts[0];
    if (!sheetIsEmpty) {
      const match = layouts.find((l) => sameCells(trimmed, l.headers));
      if (match) layout = match;
      else {
        throw new PlcSheetSchemaMismatchError(
          "This PLC sheet was created with an older schema and can't be appended to safely. " +
            'Ask the PLC lead to recreate the shared sheet (the next export will create a fresh one).',
          trimmed,
          headers
        );
      }
    }

    const rowsToAppend = sheetIsEmpty
      ? [layout.headers, ...layout.dataRows]
      : layout.dataRows;

    const appendRes = await this.session.request(
      `${SHEETS_API_URL}/${spreadsheetId}/values/${encodedTitle}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: this.jsonHeaders,
        body: JSON.stringify({
          values: rowsToAppend,
        }),
      }
    );

    if (!appendRes.ok) {
      const err = await appendRes.text();
      console.error('Sheets append error:', err);
      if (appendRes.status === 404 || appendRes.status === 403) {
        throw new PlcSheetMissingError(
          'Shared PLC sheet is missing or inaccessible.',
          appendRes.status
        );
      }
      throw new Error(
        'Failed to append results to the shared sheet. Check your permissions.'
      );
    }

    return `https://docs.google.com/spreadsheets/d/${spreadsheetId}`;
  }

  async createPlcSheetAndShare(args: {
    plcName: string;
    quizTitle: string;
    memberEmailsToShareWith: string[];
  }): Promise<{ url: string; spreadsheetId: string }> {
    const title = `${args.plcName} – ${args.quizTitle} – Results`;
    const createRes = await this.session.request(SHEETS_API_URL, {
      method: 'POST',
      headers: this.jsonHeaders,
      body: JSON.stringify({
        properties: { title },
        sheets: [{ properties: { title: 'Results' } }],
      }),
    });
    if (!createRes.ok) {
      const err = await createRes.text();
      console.error('PLC sheet create error:', err);
      if (createRes.status === 401 || createRes.status === 403) {
        throw authError(
          'Google Sheets access is not granted. Sign in again to enable PLC sharing.'
        );
      }
      throw new Error('Failed to create the PLC shared sheet.');
    }
    const sheet = (await createRes.json()) as {
      spreadsheetId: string;
      spreadsheetUrl: string;
    };

    const unique = new Set(
      args.memberEmailsToShareWith
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.length > 0 && e.includes('@'))
    );
    for (const email of unique) {
      try {
        await this.grantSheetWriterPermission(sheet.spreadsheetId, email);
      } catch (err) {
        console.error(`Failed to share PLC sheet with ${email}:`, err);
      }
    }

    return { url: sheet.spreadsheetUrl, spreadsheetId: sheet.spreadsheetId };
  }

  private async grantSheetWriterPermission(
    spreadsheetId: string,
    email: string
  ): Promise<void> {
    const res = await this.session.request(
      `${DRIVE_API_URL}/files/${spreadsheetId}/permissions?sendNotificationEmail=false`,
      {
        method: 'POST',
        headers: this.jsonHeaders,
        body: JSON.stringify({
          role: 'writer',
          type: 'user',
          emailAddress: email,
        }),
      }
    );
    if (!res.ok) {
      const body = await res.text();
      throw new Error(
        `Drive permission grant failed (${res.status}): ${body.slice(0, 200)}`
      );
    }
  }

  async createVideoActivityTemplate(title: string): Promise<string> {
    const headers = [
      'Timestamp (MM:SS)',
      'Question Text',
      'Correct Answer',
      'Incorrect 1',
      'Incorrect 2',
      'Incorrect 3',
      'Time Limit (seconds)',
    ];

    const exampleRow = ['01:30', 'What is 2+2?', '4', '1', '2', '3', '30'];

    const allRows = [headers, exampleRow];

    const createRes = await this.session.request(
      'https://sheets.googleapis.com/v4/spreadsheets',
      {
        method: 'POST',
        headers: this.jsonHeaders,
        body: JSON.stringify({
          properties: { title: `${title} Template` },
          sheets: [
            {
              properties: { title: 'Video Activity Template' },
              data: [
                {
                  startRow: 0,
                  startColumn: 0,
                  rowData: allRows.map((row) => ({
                    values: row.map((cell) => ({
                      userEnteredValue: { stringValue: cell },
                    })),
                  })),
                },
              ],
            },
          ],
        }),
      }
    );

    if (!createRes.ok) {
      const err = await createRes.text();
      console.error('Sheets create template error:', err);
      throw new Error('Failed to create template spreadsheet');
    }

    const sheet = (await createRes.json()) as {
      spreadsheetId: string;
      spreadsheetUrl: string;
      sheets?: { properties?: { sheetId?: number } }[];
    };

    const sheetId = sheet.sheets?.[0]?.properties?.sheetId;
    if (sheetId === undefined) {
      throw new Error(
        'Failed to read sheetId from created template spreadsheet'
      );
    }
    const formatRes = await this.session.request(
      `${SHEETS_API_URL}/${sheet.spreadsheetId}:batchUpdate`,
      {
        method: 'POST',
        headers: this.jsonHeaders,
        body: JSON.stringify({
          requests: [
            {
              repeatCell: {
                range: {
                  sheetId,
                  startColumnIndex: 0,
                  endColumnIndex: 1,
                },
                cell: {
                  userEnteredFormat: { numberFormat: { type: 'TEXT' } },
                },
                fields: 'userEnteredFormat.numberFormat',
              },
            },
          ],
        }),
      }
    );

    if (!formatRes.ok) {
      const err = await formatRes.text();
      console.error('Sheets format timestamp column error:', err);
      throw new Error('Failed to format template timestamp column');
    }

    return sheet.spreadsheetUrl;
  }

  private static readonly QUIZ_TEMPLATE_HEADERS = [
    'Time Limit (seconds)',
    'Question Text',
    'Type',
    'Correct Answer',
    'Incorrect 1',
    'Incorrect 2',
    'Incorrect 3',
    'Incorrect 4',
  ];

  private static readonly QUIZ_TEMPLATE_EXAMPLES = [
    [
      '',
      'What is the capital of France?',
      'MC',
      'Paris',
      'London',
      'Berlin',
      'Madrid',
      'Rome',
    ],
    [
      '',
      'The powerhouse of the cell is the ___.',
      'FIB',
      'mitochondria',
      '',
      '',
      '',
      '',
    ],
    [
      '',
      'Match the country to its capital.',
      'Matching',
      'France:Paris|Germany:Berlin|Japan:Tokyo',
      '',
      '',
      '',
      '',
    ],
    [
      '',
      'Put these events in chronological order.',
      'Ordering',
      'Declaration of Independence|Civil War|World War I|Moon Landing',
      '',
      '',
      '',
      '',
    ],
  ];

  static getQuizTemplateTSV(): string {
    return [
      QuizDriveService.QUIZ_TEMPLATE_HEADERS,
      ...QuizDriveService.QUIZ_TEMPLATE_EXAMPLES,
    ]
      .map((row) => row.join('\t'))
      .join('\n');
  }

  async createQuizTemplate(): Promise<string> {
    const allRows = [
      QuizDriveService.QUIZ_TEMPLATE_HEADERS,
      ...QuizDriveService.QUIZ_TEMPLATE_EXAMPLES,
    ];

    const createRes = await this.session.request(SHEETS_API_URL, {
      method: 'POST',
      headers: this.jsonHeaders,
      body: JSON.stringify({
        properties: { title: 'Quiz Import Template' },
        sheets: [
          {
            properties: { title: 'Quiz Template' },
            data: [
              {
                startRow: 0,
                startColumn: 0,
                rowData: allRows.map((row) => ({
                  values: row.map((cell) => ({
                    userEnteredValue: { stringValue: cell },
                  })),
                })),
              },
            ],
          },
        ],
      }),
    });

    if (!createRes.ok) {
      const err = await createRes.text();
      console.error('Sheets create quiz template error:', err);
      throw new Error('Failed to create quiz template spreadsheet');
    }

    const sheet = (await createRes.json()) as { spreadsheetUrl: string };
    return sheet.spreadsheetUrl;
  }
}
