import React from 'react';
import type {
  ImportAdapter,
  ImportParseResult,
  ImportSourcePayload,
  ImportValidationResult,
} from '@/components/common/library/types';
import type { VideoActivityData, VideoActivityQuestion } from '@/types';
import { csvDataRows } from '@/utils/csv';
import { mmSsToSeconds, secondsToMmSs } from '@/utils/videoTimestamp';

const isQuestionRow = (cells: string[]): boolean =>
  cells[0] === '' || /\d/.test(cells[0]);

function parseCsv(content: string): VideoActivityQuestion[] {
  const rows = csvDataRows(content, isQuestionRow);
  if (rows.length === 0) throw new Error('CSV is empty');

  return rows.map(({ cells, line }) => {
    const timestampStr = cells[0] || '00:00';
    const text = cells[1] || '';
    const correctAnswer = cells[2] || '';
    const incorrectAnswers = [cells[3], cells[4], cells[5]].filter(
      (a): a is string => !!a
    );
    const timeLimit = parseInt(cells[6] || '30');

    const timestamp = mmSsToSeconds(timestampStr);
    if (isNaN(timestamp)) {
      throw new Error(
        `Invalid timestamp format on line ${line}: ${timestampStr}. Use MM:SS.`
      );
    }

    if (!text || !correctAnswer) {
      throw new Error(
        `Missing question text or correct answer on line ${line}`
      );
    }

    return {
      id: crypto.randomUUID(),
      timestamp,
      text,
      type: 'MC',
      correctAnswer,
      incorrectAnswers,
      timeLimit: isNaN(timeLimit) ? 30 : timeLimit,
    };
  });
}

export function validateVideoActivityData(
  data: VideoActivityData
): ImportValidationResult {
  const errors: string[] = [];
  const { questions } = data;

  if (questions.length === 0) {
    errors.push('No questions found. Add at least one row.');
    return { ok: false, errors };
  }

  let lastTs = -Infinity;
  questions.forEach((q, i) => {
    if (!q.text) errors.push(`Question ${i + 1}: missing question text.`);
    if (!q.correctAnswer && q.type !== 'SA')
      errors.push(`Question ${i + 1}: missing correct answer.`);
    if (q.timestamp <= lastTs) {
      errors.push(
        `Question ${i + 1}: timestamp ${secondsToMmSs(q.timestamp)} is not after the previous question's timestamp.`
      );
    }
    lastTs = q.timestamp;
  });

  return { ok: errors.length === 0, errors };
}

export function renderVideoActivityPreview(
  data: VideoActivityData
): React.ReactNode {
  if (!data.questions || data.questions.length === 0) {
    return React.createElement(
      'p',
      {
        className: 'text-sm text-slate-500 italic',
      },
      'No questions parsed yet.'
    );
  }

  return React.createElement(
    'div',
    { className: 'space-y-2' },
    React.createElement(
      'p',
      {
        className:
          'text-xs font-semibold uppercase tracking-wide text-slate-500',
      },
      `${data.questions.length} question${data.questions.length === 1 ? '' : 's'}`
    ),
    React.createElement(
      'ul',
      {
        className:
          'max-h-72 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white',
      },
      data.questions.map((q, i) =>
        React.createElement(
          'li',
          {
            key: q.id ?? i,
            className: 'flex items-start gap-3 px-3 py-2',
          },
          React.createElement(
            'span',
            {
              className:
                'shrink-0 font-mono text-xs font-semibold text-brand-blue-primary tabular-nums',
            },
            secondsToMmSs(q.timestamp)
          ),
          React.createElement(
            'span',
            { className: 'text-sm text-slate-700 truncate' },
            q.text
          )
        )
      )
    )
  );
}

export interface VideoActivityImportAdapterOptions {
  title: string;
  youtubeUrl: string;
  onSave: (activity: VideoActivityData, savedTitle: string) => Promise<void>;
  createTemplateSheet?: () => Promise<string>;
  templateInstructions?: React.ReactNode;
  aiAssist?: {
    promptPlaceholder: string;
    generate: (ctx: { prompt: string }) => Promise<VideoActivityData>;
  };
}

export function createVideoActivityImportAdapter(
  options: VideoActivityImportAdapterOptions
): ImportAdapter<VideoActivityData> {
  const {
    title,
    youtubeUrl,
    onSave,
    createTemplateSheet,
    templateInstructions,
    aiAssist,
  } = options;

  const parse = async (
    source: ImportSourcePayload
  ): Promise<ImportParseResult<VideoActivityData>> => {
    let csvText = '';
    const warnings: string[] = [];

    if (source.kind === 'csv') {
      csvText = source.text;
    } else if (source.kind === 'file') {
      csvText = await source.file.text();
    } else if (source.kind === 'sheet') {
      throw new Error(
        'Paste the CSV content from the Sheet into the CSV tab — direct Sheet fetch is not supported.'
      );
    } else if (source.kind === 'json') {
      throw new Error(
        'JSON import is not supported for Video Activities. Please use CSV.'
      );
    }

    const questions = parseCsv(csvText.trim());
    questions.sort((a, b) => a.timestamp - b.timestamp);

    const now = Date.now();
    const data: VideoActivityData = {
      id: crypto.randomUUID(),
      title,
      youtubeUrl,
      questions,
      createdAt: now,
      updatedAt: now,
    };

    return { data, warnings };
  };

  const adapter: ImportAdapter<VideoActivityData> = {
    widgetLabel: 'Video Activity',
    supportedSources: ['csv', 'file'],
    ...(createTemplateSheet
      ? {
          templateHelper: {
            createTemplate: async () => {
              const url = await createTemplateSheet();
              return { url };
            },
            instructions: templateInstructions ?? null,
          },
        }
      : {}),
    parse,
    validate: validateVideoActivityData,
    renderPreview: renderVideoActivityPreview,
    save: async (data, savedTitle) => {
      const activity: VideoActivityData = {
        ...data,
        title: savedTitle.trim() || data.title,
        updatedAt: Date.now(),
      };
      await onSave(activity, activity.title);
    },
    ...(aiAssist
      ? {
          aiAssist: {
            promptPlaceholder: aiAssist.promptPlaceholder,
            generate: async (ctx) => {
              const generated = await aiAssist.generate(ctx);
              return {
                ...generated,
                title: generated.title || title,
                youtubeUrl: generated.youtubeUrl || youtubeUrl,
              };
            },
          },
        }
      : {}),
  };

  return adapter;
}
