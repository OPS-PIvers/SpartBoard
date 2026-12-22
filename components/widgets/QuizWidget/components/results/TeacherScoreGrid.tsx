import React, { useRef, useState } from 'react';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { useGradeWriteQueue } from '@/hooks/useGradeWriteQueue';
import type { QuizQuestion, QuizResponse, WrittenAnswerGrade } from '@/types';
import { formatScore } from '@/utils/formatScore';
import { parsePoints } from '@/utils/gradeDraft';
import { isPartialRubricGrade } from '@/utils/quizPublicLevel2';
import { compareNameText } from '@/utils/studentName';
import { hasTeacherScoredEntry } from '@/utils/quizTeacherScored';

const SMALL_TEXT = {
  fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
} as const;
const BODY_TEXT = {
  fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
} as const;

export interface TeacherScoreGridActions {
  teacherUid: string;
  keyOf: (response: QuizResponse) => string;
  nameOf: (response: QuizResponse) => string;
  onSaveGrade: (
    responseKey: string,
    questionId: string,
    grade: WrittenAnswerGrade
  ) => Promise<void>;
  onClearGrade: (responseKey: string, questionId: string) => Promise<void>;
  onOpenGrader: (target: { questionId: string; responseKey: string }) => void;
}

interface Draft {
  text: string;
  gradedAt: number | undefined;
}

const savedText = (grade: WrittenAnswerGrade | undefined): string =>
  !grade || grade.excused ? '' : formatScore(grade.pointsAwarded);

function typedGrade(
  question: QuizQuestion,
  previous: WrittenAnswerGrade | undefined,
  points: number,
  teacherUid: string
): WrittenAnswerGrade {
  const kept: Partial<WrittenAnswerGrade> = { ...previous };
  delete kept.excused;
  if (
    previous &&
    (previous.pointsAwarded !== points ||
      isPartialRubricGrade(question, previous))
  ) {
    delete kept.rubricScores;
    delete kept.paperRubric;
  }
  return {
    ...kept,
    pointsAwarded: points,
    gradedBy: teacherUid,
    gradedAt: Date.now(),
  };
}

export const TeacherScoreGrid: React.FC<{
  question: QuizQuestion;
  number: number;
  responses: readonly QuizResponse[];
  actions: TeacherScoreGridActions;
}> = ({ question, number, responses, actions }) => {
  const { teacherUid, keyOf, nameOf, onSaveGrade, onClearGrade } = actions;
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(
    () => new Map()
  );
  const [clearFailed, setClearFailed] = useState(false);
  const queue = useGradeWriteQueue(onSaveGrade);
  const inputs = useRef(new Map<number, HTMLInputElement>());
  const max = question.points ?? 1;
  const rows = responses
    .filter((r) => hasTeacherScoredEntry(question, r))
    .map((response) => ({
      response,
      key: keyOf(response),
      name: nameOf(response),
      grade: response.grading?.[question.id],
    }))
    .sort(
      (a, b) =>
        compareNameText(a.name, b.name) ||
        (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    );
  const scored = rows.filter((r) => r.grade).length;

  const draftOf = (row: (typeof rows)[number]): string | undefined => {
    const draft = drafts.get(row.key);
    return draft && draft.gradedAt === row.grade?.gradedAt
      ? draft.text
      : undefined;
  };

  const commit = (row: (typeof rows)[number]) => {
    const text = draftOf(row)?.trim();
    if (text === undefined) return;
    const unfinishedRubric =
      !!row.grade && isPartialRubricGrade(question, row.grade);
    if (text === savedText(row.grade) && (text === '' || !unfinishedRubric))
      return;
    if (text === '') {
      if (!row.grade) return;
      setClearFailed(false);
      void queue
        .flushAll()
        .then(() => onClearGrade(row.key, question.id))
        .catch(() => setClearFailed(true));
      return;
    }
    const points = parsePoints(text, max);
    if (points === null) return;
    queue.enqueue(
      row.key,
      question.id,
      typedGrade(question, row.grade, points, teacherUid),
      row.name
    );
  };

  const focusRow = (index: number) => {
    const el = inputs.current.get(index);
    el?.focus();
    el?.select();
  };

  if (rows.length === 0)
    return (
      <p className="font-sans text-brand-gray-primary" style={SMALL_TEXT}>
        No one has submitted yet.
      </p>
    );

  const failed = queue.failed.length > 0 || clearFailed;

  return (
    <div className="flex flex-col" style={{ gap: 'min(6px, 1.5cqmin)' }}>
      <div
        className="flex items-center justify-between font-sans text-brand-gray-dark"
        style={{ ...SMALL_TEXT, gap: 'min(8px, 2cqmin)' }}
      >
        <span className="font-semibold tabular-nums">
          {scored} of {rows.length} scored
        </span>
        <span role="status">
          {failed ? (
            <span className="font-semibold text-brand-red-primary">
              Some scores did not save.{' '}
              <button
                type="button"
                onClick={() => {
                  setClearFailed(false);
                  queue.retryAll();
                }}
                {...tourTypeAttr('quiz-results.teacher-score-retry', 'quiz')}
                className="underline"
              >
                Try again
              </button>
            </span>
          ) : queue.status === 'saving' ? (
            'Saving'
          ) : queue.status === 'saved' ? (
            'Saved'
          ) : (
            ''
          )}
        </span>
      </div>
      <ul className="flex flex-col">
        {rows.map((row, i) => {
          const draft = draftOf(row);
          const value = draft ?? savedText(row.grade);
          const invalid =
            value.trim() !== '' && parsePoints(value, max) === null;
          return (
            <li
              key={row.key}
              className="flex items-center border-t border-brand-gray-lightest"
              style={{
                gap: 'min(8px, 2cqmin)',
                padding: 'min(4px, 1cqmin) 0',
              }}
            >
              <span
                className="min-w-0 flex-1 truncate font-sans text-brand-gray-darkest"
                style={BODY_TEXT}
                title={row.name}
              >
                {row.name}
              </span>
              {invalid && (
                <span
                  id={`teacher-score-error-${question.id}-${i}`}
                  className="shrink-0 font-sans text-brand-red-primary"
                  style={SMALL_TEXT}
                >
                  Enter 0 to {formatScore(max)}
                </span>
              )}
              {question.rubricSnapshot && (
                <button
                  type="button"
                  onClick={() =>
                    actions.onOpenGrader({
                      questionId: question.id,
                      responseKey: row.key,
                    })
                  }
                  aria-label={`Open the rubric for ${row.name}`}
                  {...tourFieldAttr(
                    'quiz-results.teacher-score-rubric',
                    'quiz',
                    `row-${i + 1}`
                  )}
                  className="shrink-0 rounded-sm font-sans font-semibold text-brand-blue-primary hover:underline"
                  style={SMALL_TEXT}
                >
                  Rubric
                </button>
              )}
              <input
                ref={(el) => {
                  if (el) inputs.current.set(i, el);
                  else inputs.current.delete(i);
                }}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={value}
                aria-label={`Score for ${row.name}, question ${number}`}
                aria-invalid={invalid}
                aria-describedby={
                  invalid
                    ? `teacher-score-error-${question.id}-${i}`
                    : undefined
                }
                {...tourFieldAttr(
                  'quiz-results.teacher-score',
                  'quiz',
                  `row-${i + 1}`
                )}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  const text = e.target.value;
                  setDrafts((prev) =>
                    new Map(prev).set(row.key, {
                      text,
                      gradedAt: row.grade?.gradedAt,
                    })
                  );
                }}
                onBlur={() => commit(row)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    if (i === rows.length - 1) commit(row);
                    else focusRow(i + 1);
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    focusRow(i - 1);
                  }
                }}
                className={`shrink-0 rounded-md border bg-white text-right font-sans font-semibold tabular-nums text-brand-gray-darkest focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary ${
                  invalid
                    ? 'border-brand-red-primary'
                    : 'border-brand-gray-light'
                }`}
                style={{
                  ...BODY_TEXT,
                  width: 'max(48px, min(56px, 16cqmin))',
                  height: 'max(32px, min(36px, 10cqmin))',
                  padding: '0 min(8px, 2cqmin)',
                }}
              />
              <span
                className="shrink-0 font-sans tabular-nums text-brand-gray-primary"
                style={BODY_TEXT}
              >
                / {formatScore(max)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
