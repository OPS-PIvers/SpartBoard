import React from 'react';
import type { ImportAdapter } from '@/components/common/library';
import type { QuizData, QuizQuestion } from '@/types';
import { generateQuiz, type GeneratedQuestion } from '@/utils/ai';
import {
  documentKind,
  extractedToQuizData,
  readQuizDocument,
  reviewExtrasFor,
  readByLabel,
  type AiExtractFn,
  type ExtractedImage,
  type RemoteImageFetcher,
} from '@/utils/quizDocumentImport';
import { reportingLmsExportFailure } from '@/utils/import/logLmsExportFailure';
import { readTestAndKey } from '@/utils/quizDocumentImport/readTestAndKey';
import type { AiExtractVersionsFn } from '@/utils/quizDocumentImport/aiReader';
import {
  VERSIONS_NEED_AI,
  buildVersionImport,
  looksVersioned,
  planProblems,
  registerVersionImport,
  testSetWarnings,
  versionImportFor,
  withUploadedPictures,
  withVersionPlan,
  type VersionImportBuild,
} from '@/utils/quizDocumentImport/versionPlan';
import { QuizDocumentReview } from '../components/QuizDocumentReview';
import { QuizVersionReview } from '../components/QuizVersionReview';
import { QuizDriveService } from '@/utils/quizDriveService';
import { notScoredQuestionIds } from '@/utils/quizSectionScoring';
import { flagMissingKeys, missingKeyNumbers } from '@/utils/quizNeedsKey';

const AI_READABLE_KINDS = new Set<string | null>(['pdf', 'docx']);

export interface QuizImportAdapterDeps {
  widgetLabel?: string;
  aiTimeLimits?: boolean;
  saveQuiz: (data: QuizData) => Promise<void>;
  importFromSheet: (
    sheetUrl: string,
    title: string,
    token?: string | null
  ) => Promise<QuizData>;
  importFromCSV: (csvContent: string, title: string) => Promise<QuizData>;
  createQuizTemplate: (token?: string | null) => Promise<string>;
  ensureDriveScope: () => Promise<string | null>;
  pickSheet: () => Promise<{ url: string } | null>;
  pickDocument?: () => Promise<{ file: Blob; fileName: string } | null>;
  canImportDocuments?: boolean;
  canImportLmsExport?: boolean;
  canUseAi?: boolean;
  loadStandardCodes?: () => Promise<ReadonlySet<string>>;
  attachDocumentImages?: (quiz: QuizData) => Promise<QuizData>;
  fetchRemoteImage?: RemoteImageFetcher;
  onDocumentImages?: (images: readonly ExtractedImage[]) => void;
  documentImages?: () => readonly ExtractedImage[];
  aiExtract?: AiExtractFn;
  plainVersions?: boolean;
  importStructure?: boolean;
  aiExtractVersions?: AiExtractVersionsFn;
  saveVersionImport?: (build: VersionImportBuild) => Promise<void>;
}

const DRIVE_ACCESS_ERROR =
  'Google Drive access is required. Please sign in again and try again.';

const PLACEHOLDER_TITLE = '__quiz_import__';

const LMS_EXPORT_UPLOAD = {
  accept: '.zip',
  hint: 'LMS export (.zip)',
  noun: 'an LMS export (.zip)',
  withBulk: {
    hint: 'LMS export (.zip or .imscc)',
    noun: 'an LMS export (.zip or .imscc)',
  },
};

const TEMPLATE_INSTRUCTIONS: React.ReactNode = React.createElement(
  'div',
  { className: 'space-y-2' },
  React.createElement(
    'p',
    { className: 'font-bold text-slate-700' },
    'Column layout (left to right):'
  ),
  React.createElement(
    'div',
    {
      className:
        'space-y-1 font-mono bg-white/60 p-2 rounded-lg border border-slate-200',
    },
    React.createElement(
      'p',
      null,
      React.createElement(
        'span',
        { className: 'font-bold text-brand-red-primary' },
        'A:'
      ),
      ' Time Limit (seconds)'
    ),
    React.createElement(
      'p',
      null,
      React.createElement(
        'span',
        { className: 'font-bold text-brand-red-primary' },
        'B:'
      ),
      ' Question Text'
    ),
    React.createElement(
      'p',
      null,
      React.createElement(
        'span',
        { className: 'font-bold text-brand-red-primary' },
        'C:'
      ),
      ' Type (MC, FIB, Matching, Ordering)'
    ),
    React.createElement(
      'p',
      null,
      React.createElement(
        'span',
        { className: 'font-bold text-brand-red-primary' },
        'D:'
      ),
      ' Correct Answer'
    ),
    React.createElement(
      'p',
      null,
      React.createElement(
        'span',
        { className: 'font-bold text-brand-red-primary' },
        'E–H:'
      ),
      ' Incorrect 1–4 (MC only)'
    )
  ),
  React.createElement(
    'p',
    { className: 'text-slate-500 italic' },
    React.createElement('strong', null, 'Tip:'),
    ' Use “Create template” to get a ready-to-fill Google Sheet with example rows.'
  )
);

const QUESTION_TYPES: ReadonlyArray<QuizQuestion['type']> = [
  'MC',
  'FIB',
  'Matching',
  'Ordering',
  'MA',
];

export function coerceGeneratedQuestion(
  q: GeneratedQuestion,
  keepTimeLimit = false
): QuizQuestion {
  const rawType = q.type ?? 'MC';
  const type = (
    QUESTION_TYPES.includes(rawType as QuizQuestion['type']) ? rawType : 'MC'
  ) as QuizQuestion['type'];
  return {
    id: crypto.randomUUID(),
    text: q.text,
    timeLimit: keepTimeLimit ? (q.timeLimit ?? 30) : 0,
    type,
    correctAnswer: q.correctAnswer ?? '',
    incorrectAnswers: q.incorrectAnswers ?? [],
  };
}

const BADGE_COLORS: Record<string, string> = {
  MC: 'bg-blue-100 text-blue-700 border-blue-200',
  FIB: 'bg-amber-100 text-amber-700 border-amber-200',
  Matching: 'bg-orange-100 text-orange-700 border-orange-200',
  Ordering: 'bg-teal-100 text-teal-700 border-teal-200',
  MA: 'bg-emerald-100 text-emerald-700 border-emerald-200',
};

function renderQuizPreview(data: QuizData): React.ReactNode {
  return React.createElement(
    'div',
    { className: 'space-y-3' },
    React.createElement(
      'div',
      { className: 'flex items-center justify-between' },
      React.createElement(
        'p',
        { className: 'font-bold text-slate-700' },
        `${data.questions.length} question${data.questions.length === 1 ? '' : 's'} ready`
      ),
      data.title
        ? React.createElement(
            'p',
            {
              className:
                'text-xs font-semibold uppercase tracking-widest text-slate-400 truncate max-w-[60%]',
            },
            data.title
          )
        : null
    ),
    React.createElement(
      'div',
      {
        className: 'space-y-2 max-h-72 overflow-y-auto pr-1 custom-scrollbar',
      },
      ...data.questions.map((q, i) =>
        React.createElement(
          'div',
          {
            key: q.id,
            className:
              'flex items-start gap-3 p-2.5 bg-white border border-slate-200 rounded-xl shadow-xs',
          },
          React.createElement(
            'span',
            {
              className: 'font-bold text-slate-300 shrink-0 text-[11px] pt-0.5',
            },
            `${i + 1}.`
          ),
          React.createElement(
            'div',
            { className: 'flex-1 min-w-0' },
            React.createElement(
              'p',
              {
                className: 'font-bold text-slate-800 truncate text-xs',
              },
              q.text
            ),
            React.createElement(
              'div',
              { className: 'flex items-center gap-2 mt-1' },
              React.createElement(
                'span',
                {
                  className: `font-black rounded-md border tracking-wider text-[9px] px-1.5 uppercase ${
                    BADGE_COLORS[q.type] ?? ''
                  }`,
                },
                q.type
              ),
              q.timeLimit > 0
                ? React.createElement(
                    'span',
                    {
                      className: 'font-bold text-slate-500 text-[10px]',
                    },
                    `⏱ ${q.timeLimit}s`
                  )
                : null
            )
          )
        )
      )
    )
  );
}

function withKeysFlagged(data: QuizData): {
  data: QuizData;
  warnings: string[];
} {
  const missing = missingKeyNumbers(data.questions, notScoredQuestionIds(data));
  if (missing.length === 0) return { data, warnings: [] };
  return {
    data: flagMissingKeys(data),
    warnings: [
      missing.length === 1
        ? `Question ${missing[0]} has no correct answer.`
        : `Questions ${missing.join(', ')} have no correct answer.`,
    ],
  };
}

export function createQuizImportAdapter(
  deps: QuizImportAdapterDeps
): ImportAdapter<QuizData> {
  return {
    widgetLabel: deps.widgetLabel ?? 'Quiz',
    supportedSources: deps.canImportDocuments
      ? ['sheet', 'csv', 'document', 'form']
      : ['sheet', 'csv', 'form'],
    pickSheet: deps.pickSheet,
    ...(deps.canImportDocuments ? { supportsKeyFile: true } : {}),
    ...(deps.canImportDocuments && deps.aiExtract
      ? { supportsAiReader: true }
      : {}),
    ...(deps.canImportDocuments && deps.pickDocument
      ? { pickDocument: deps.pickDocument }
      : {}),
    ...(deps.canImportDocuments || deps.canImportLmsExport
      ? { extraUpload: LMS_EXPORT_UPLOAD }
      : {}),
    templateHelper: {
      createTemplate: async () => {
        const token = await deps.ensureDriveScope();
        if (!token) throw new Error(DRIVE_ACCESS_ERROR);
        const url = await deps.createQuizTemplate(token);
        return { url };
      },
      instructions: TEMPLATE_INSTRUCTIONS,
    },
    ...(deps.canUseAi
      ? {
          aiAssist: {
            promptPlaceholder:
              'e.g. A 5-question quiz about the solar system for 3rd graders.',
            generate: async ({ prompt }) => {
              deps.onDocumentImages?.([]);
              const result = await generateQuiz(prompt, { MC: 5 });
              return {
                id: crypto.randomUUID(),
                title: result.title,
                questions: result.questions.map((q) =>
                  coerceGeneratedQuestion(q, deps.aiTimeLimits === true)
                ),
                createdAt: Date.now(),
                updatedAt: Date.now(),
              };
            },
          },
        }
      : {}),
    parse: async (source) => {
      deps.onDocumentImages?.([]);
      if (source.kind === 'sheet') {
        const token = await deps.ensureDriveScope();
        if (!token) throw new Error(DRIVE_ACCESS_ERROR);
        const data = await deps.importFromSheet(
          source.url,
          PLACEHOLDER_TITLE,
          token
        );
        return withKeysFlagged(data);
      }
      if (source.kind === 'csv') {
        const data = await deps.importFromCSV(source.text, PLACEHOLDER_TITLE);
        return withKeysFlagged(data);
      }
      if (source.kind === 'form') {
        const { formToExtractedQuiz } =
          await import('@/utils/import/googleForms');
        const extracted = await formToExtractedQuiz(
          source.title,
          source.form,
          deps.fetchRemoteImage ?? (() => Promise.resolve(null))
        );
        deps.onDocumentImages?.(extracted.images);
        return {
          data: extractedToQuizData(extracted),
          warnings: extracted.warnings,
        };
      }
      if (
        source.kind === 'file' &&
        documentKind(source.file, source.file.name) === 'cartridge'
      ) {
        const extracted = await reportingLmsExportFailure(
          readQuizDocument(source.file, {
            fileName: source.file.name,
            multiAnswer: true,
            ...(deps.fetchRemoteImage
              ? { fetchRemoteImage: deps.fetchRemoteImage }
              : {}),
          })
        );
        deps.onDocumentImages?.(extracted.images);
        return {
          data: extractedToQuizData(extracted),
          warnings: extracted.warnings,
        };
      }
      if (source.kind === 'document') {
        const extracted = await reportingLmsExportFailure(
          readTestAndKey(
            {
              file: source.file,
              fileName: source.fileName,
              ...(source.pages ? { pages: source.pages } : {}),
            },
            {
              aiExtract: deps.aiExtract,
              ...(deps.aiExtractVersions
                ? { aiExtractVersions: deps.aiExtractVersions }
                : {}),
              ...(deps.plainVersions ? { plainVersions: true } : {}),
              key: source.keyFile,
              ...(source.useAi === false ? { useAi: false } : {}),
              multiAnswer: true,
              passages: true,
              ...(deps.importStructure ? { structure: true } : {}),
              pdfMarks: true,
              answerPictures: true,
              ...(deps.fetchRemoteImage
                ? { fetchRemoteImage: deps.fetchRemoteImage }
                : {}),
            }
          )
        );
        deps.onDocumentImages?.(extracted.images);
        if (extracted.testSet) {
          return {
            data: registerVersionImport(extracted.testSet),
            warnings: testSetWarnings(extracted.testSet),
            ...(extracted.readBy
              ? { note: readByLabel(extracted.readBy) }
              : {}),
            ...(deps.aiExtract &&
            deps.aiExtractVersions &&
            source.useAi === false &&
            extracted.readBy === 'plain'
              ? { aiRetry: true }
              : {}),
          };
        }
        const versionsNeedAi =
          extracted.readBy !== 'ai' &&
          looksVersioned([
            extracted.title,
            ...extracted.questions.map((q) => q.text),
          ]);
        const standardCodes = await deps
          .loadStandardCodes?.()
          .catch(() => undefined);
        return {
          data: extractedToQuizData(extracted, {
            sections: true,
            equations: true,
            ...(standardCodes ? { standardsFromText: standardCodes } : {}),
          }),
          warnings: [
            ...(versionsNeedAi ? [VERSIONS_NEED_AI] : []),
            ...extracted.warnings,
          ],
          ...(extracted.readBy ? { note: readByLabel(extracted.readBy) } : {}),
          ...(deps.aiExtract &&
          source.useAi === false &&
          extracted.readBy === 'plain' &&
          AI_READABLE_KINDS.has(documentKind(source.file, source.fileName))
            ? { aiRetry: true }
            : {}),
        };
      }
      throw new Error(
        `Unsupported source kind for Quiz import: ${source.kind}`
      );
    },
    validate: (data) => {
      const versioned = versionImportFor(data);
      if (versioned) {
        const problems = planProblems(versioned.plan);
        return { ok: problems.length === 0, errors: problems };
      }
      const errors: string[] = [];
      if (!data.questions || data.questions.length === 0) {
        errors.push('Quiz must contain at least one question.');
      }
      for (const [i, q] of data.questions.entries()) {
        if (!q.text?.trim()) {
          errors.push(`Question ${i + 1} is missing text.`);
        }
      }
      return { ok: errors.length === 0, errors };
    },
    renderPreview: renderQuizPreview,
    ...(deps.canImportDocuments
      ? {
          renderReview: (
            data: QuizData,
            onChange: (next: QuizData) => void
          ) => {
            const versioned = versionImportFor(data);
            if (versioned) {
              return React.createElement(QuizVersionReview, {
                set: versioned.set,
                plan: versioned.plan,
                onChange: (plan) => onChange(withVersionPlan(data, plan)),
              });
            }
            return React.createElement(QuizDocumentReview, {
              data,
              onChange,
              images: deps.documentImages?.() ?? [],
              keySummary: reviewExtrasFor(data)?.keySummary,
              suggestedTargets: reviewExtrasFor(data)?.suggestedTargets,
              standardCodes: reviewExtrasFor(data)?.standardCodes,
            });
          },
        }
      : {}),
    suggestTitle: (data) =>
      data.title && data.title !== PLACEHOLDER_TITLE ? data.title : undefined,
    save: async (data, title) => {
      const versioned = versionImportFor(data);
      if (versioned) {
        if (!deps.saveVersionImport)
          throw new Error('Versions can’t be saved here.');
        const build = buildVersionImport(versioned.set, versioned.plan, {
          folderTitle: title,
        });
        const upload = deps.attachDocumentImages;
        await deps.saveVersionImport(
          upload ? await withUploadedPictures(build, upload) : build
        );
        return;
      }
      const finalTitle = title.trim() || data.title || 'Untitled Quiz';
      const now = Date.now();
      const flagged = flagMissingKeys(data);
      const withImages = deps.attachDocumentImages
        ? await deps.attachDocumentImages(flagged)
        : flagged;
      await deps.saveQuiz({
        ...withImages,
        title: finalTitle,
        updatedAt: now,
      });
    },
  };
}

export function getQuizTemplateTSV(): string {
  return QuizDriveService.getQuizTemplateTSV();
}
