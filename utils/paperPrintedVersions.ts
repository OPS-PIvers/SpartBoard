import type {
  PaperBatch,
  PaperCopyGroupPlan,
  PaperPrintedGroupRecord,
  QuestionTranslation,
  QuizData,
  QuizQuestion,
  QuizSupport,
  StudentOverride,
} from '@/types';
import { toOverrideEditorQuestions } from '@/components/common/library/toOverrideEditorQuestions';
import { multiAnswerOptions } from '@/utils/quizMultiAnswer';
import { singleChoiceOptions, withoutIncorrect } from '@/utils/quizChoiceRows';
import { matchingPairs } from '@/utils/paperSheetPlan';
import type { ResolvedQuizAssignment } from '@/utils/questionBanks';
import { QUIZ_TRANSLATION_LANGUAGES } from '@/config/quizTranslation';
import {
  modificationLevelFields,
  modificationLevelOf,
  modifiedPartsFor,
  modifiedTextFor,
} from '@/functions/src/shared/quizModificationLevels';
import {
  hiddenOptionIdsForRule,
  type ModificationGroup,
  type PrintedGroupPick,
} from '@/components/common/library/assignStepper/modificationGroups';

const INCORRECT_ID = /-incorrect-(\d+)$/;

function withOrder(
  q: QuizQuestion,
  fields: Pick<QuizQuestion, 'incorrectAnswers' | 'optionOrder'>
): QuizQuestion {
  const { optionOrder: _order, ...rest } = q;
  return fields.optionOrder
    ? { ...rest, ...fields }
    : { ...rest, incorrectAnswers: fields.incorrectAnswers };
}

export function printedGroupQuiz(
  quiz: QuizData,
  group: Pick<
    ModificationGroup,
    'answerChoices' | 'modifiedQuestions' | 'questionIds'
  > & { modificationLevel?: 1 | 2 },
  copy?: StudentCopyRules
): QuizData {
  const hiddenChoices = copy?.hiddenChoices;
  const onlyIds = copy?.questionIds ?? group.questionIds;
  const only = onlyIds?.length ? new Set(onlyIds) : null;
  const hidden =
    hiddenOptionIdsForRule(
      toOverrideEditorQuestions(quiz),
      group.answerChoices
    ) ?? {};
  const level = modificationLevelOf(group);
  const questions = quiz.questions.map((q): QuizQuestion => {
    let next = q;
    if (level !== 0) {
      const parts = modifiedPartsFor(q, level);
      const modified = parts.text?.trim();
      if (modified) next = { ...next, text: modified };
      if (parts.stimulusIds?.length)
        next = { ...next, stimulusIds: parts.stimulusIds };
    }
    const ids = q.paperOwnTest ? undefined : hidden[q.id];
    if (ids?.length) {
      const drop = new Set(
        ids.flatMap((id) => {
          const m = INCORRECT_ID.exec(id);
          return m ? [Number(m[1])] : [];
        })
      );
      next = withOrder(
        next,
        withoutIncorrect(next, (_, i) => drop.has(i))
      );
    }
    const hiddenText = q.paperOwnTest ? undefined : hiddenChoices?.[q.id];
    if (hiddenText?.length) {
      const drop = new Set(hiddenText);
      const kept = next.incorrectAnswers.filter((a) => !drop.has(a));
      if (kept.length > 0 && kept.length < next.incorrectAnswers.length) {
        next = withOrder(
          next,
          withoutIncorrect(next, (a) => drop.has(a))
        );
      }
    }
    return next;
  });
  return {
    ...quiz,
    questions: only ? questions.filter((q) => only.has(q.id)) : questions,
  };
}

export type StudentCopyRules = Pick<
  PaperPrintedGroupRecord,
  'hiddenChoices' | 'questionIds'
>;

export function printedGroupResolved(
  resolved: ResolvedQuizAssignment,
  quiz: QuizData,
  group: Pick<
    ModificationGroup,
    'answerChoices' | 'modifiedQuestions' | 'questionIds'
  > & { modificationLevel?: 1 | 2 },
  hiddenChoices?: StudentCopyRules['hiddenChoices']
): ResolvedQuizAssignment {
  return {
    ...resolved,
    questions: printedGroupQuiz(
      { ...quiz, questions: resolved.questions, stimuli: resolved.stimuli },
      { ...group, questionIds: undefined },
      hiddenChoices ? { hiddenChoices } : undefined
    ).questions,
  };
}

export interface PrintedSupport {
  title: string;
  body: string;
}

export function printedSupports(
  supports: readonly QuizSupport[] | undefined
): PrintedSupport[] {
  return (supports ?? []).map((s) => {
    if (s.kind === 'text') return { title: s.title, body: s.text };
    if (s.kind === 'link') return { title: s.title, body: s.url };
    return {
      title: s.title,
      body: `https://drive.google.com/file/d/${s.fileId}/view`,
    };
  });
}

export function printedGroupLabel(
  number: number,
  language: string | undefined,
  translated: boolean,
  single?: boolean,
  blank?: boolean,
  copies?: boolean
): string {
  const base = copies
    ? PAPER_COPIES_LABEL
    : blank
      ? BLANK_COPY_LABEL
      : single
        ? STUDENT_COPY_LABEL
        : `Group ${number}`;
  const name = QUIZ_TRANSLATION_LANGUAGES.find(
    (l) => l.code === language
  )?.label;
  if (!name) return base;
  return `${base} · ${translated ? name : 'English'}`;
}

export const STUDENT_COPY_LABEL = 'Student copy';

export const BLANK_COPY_LABEL = 'Blank copies';

export const PAPER_COPIES_LABEL = 'Paper copies';

export function paperCopiesRecord(
  batch: Pick<PaperBatch, 'seats'>
): PaperPrintedGroupRecord {
  return Object.keys(batch.seats).length > 0
    ? { number: 0, answerChoices: 'all', copies: true }
    : { number: 0, answerChoices: 'all', blank: true };
}

export function printedGroupForPrint(
  pick: PrintedGroupPick,
  translation?: PrintedTranslation
): {
  label: string;
  students: Record<string, string[]>;
  supports: PrintedSupport[];
  translation?: PrintedTranslation;
  blank?: true;
} {
  const students: Record<string, string[]> = {};
  for (const s of pick.students)
    (students[s.rosterId] ??= []).push(s.studentId);
  return {
    label: printedGroupLabel(
      pick.number,
      pick.group.language,
      !!translation,
      pick.single,
      pick.blank
    ),
    students,
    supports: printedSupports(pick.group.supports),
    ...(translation ? { translation } : {}),
    ...(pick.blank ? { blank: true as const } : {}),
  };
}

export function printedGroupRecord(
  pick: PrintedGroupPick
): PaperPrintedGroupRecord {
  const { answerChoices, supports, language } = pick.group;
  const questionIds = pick.questionIds ?? pick.group.questionIds;
  const level = modificationLevelOf(pick.group);
  return {
    number: pick.number,
    answerChoices,
    ...(level !== 0 ? { modifiedQuestions: true } : {}),
    ...(level === 2 ? { modificationLevel: 2 as const } : {}),
    ...(supports?.length ? { supports } : {}),
    ...(language ? { language } : {}),
    ...(pick.single ? { single: true as const } : {}),
    ...(pick.blank ? { blank: true as const } : {}),
    ...(pick.hiddenChoices && Object.keys(pick.hiddenChoices).length
      ? { hiddenChoices: pick.hiddenChoices }
      : {}),
    ...(questionIds?.length ? { questionIds: [...questionIds] } : {}),
  };
}

export function studentCopyPick(
  student: { rosterId: string; studentId: string },
  override: StudentOverride | undefined
): PrintedGroupPick {
  const hidden = override?.hiddenOptionIdsByQuestion;
  const questionIds = override?.questionIds;
  return {
    number: 0,
    single: true,
    students: [student],
    ...(hidden && Object.keys(hidden).length ? { hiddenChoices: hidden } : {}),
    ...(questionIds?.length ? { questionIds } : {}),
    group: {
      id: 'student-copy',
      studentKeys: [],
      answerChoices: 'all',
      time: 'standard',
      readAloud: false,
      speechToText: false,
      printed: true,
      ...modificationLevelFields(modificationLevelOf(override)),
      ...(override?.supports?.length ? { supports: override.supports } : {}),
      ...(override?.language ? { language: override.language } : {}),
    },
  };
}

export function blankCopyPick(): PrintedGroupPick {
  return {
    number: 0,
    blank: true,
    students: [],
    group: {
      id: 'blank-copy',
      studentKeys: [],
      answerChoices: 'all',
      time: 'standard',
      readAloud: false,
      speechToText: false,
      printed: true,
    },
  };
}

export function hasOwnPaperVersion(
  override: StudentOverride | undefined
): boolean {
  if (!override) return false;
  const pick = studentCopyPick({ rosterId: '', studentId: '' }, override);
  return (
    !!pick.hiddenChoices ||
    !!pick.questionIds ||
    !!pick.group.modifiedQuestions ||
    !!pick.group.supports?.length ||
    !!pick.group.language
  );
}

export function printedCopyPlan(pick: PrintedGroupPick): PaperCopyGroupPlan {
  return { ...printedGroupRecord(pick), students: pick.students };
}

export function unprintedCopyPicks(
  plans: readonly PaperCopyGroupPlan[] | undefined,
  batches: readonly Pick<PaperBatch, 'printedGroup'>[]
): PrintedGroupPick[] {
  const printed = new Set(
    batches.flatMap((b) =>
      b.printedGroup &&
      !b.printedGroup.single &&
      !b.printedGroup.blank &&
      !b.printedGroup.copies
        ? [b.printedGroup.number]
        : []
    )
  );
  return (plans ?? [])
    .filter((p) => !printed.has(p.number))
    .map((p) => recordPick(p, p.students));
}

export function recordPick(
  record: PaperPrintedGroupRecord,
  students: PrintedGroupPick['students'] = []
): PrintedGroupPick {
  const {
    number,
    answerChoices,
    modifiedQuestions,
    modificationLevel,
    supports,
    language,
    single,
    blank,
    copies: _copies,
    hiddenChoices,
    questionIds,
  } = record;
  return {
    number,
    students,
    ...(single ? { single } : {}),
    ...(blank ? { blank } : {}),
    ...(hiddenChoices ? { hiddenChoices } : {}),
    ...(questionIds ? { questionIds } : {}),
    group: {
      id: `printed-${number}`,
      studentKeys: [],
      answerChoices,
      time: 'standard',
      readAloud: false,
      speechToText: false,
      printed: true,
      ...modificationLevelFields(
        modificationLevelOf({ modifiedQuestions, modificationLevel })
      ),
      ...(supports?.length ? { supports } : {}),
      ...(language ? { language } : {}),
    },
  };
}

export interface PaperReprintGroup {
  label: string;
  quiz: QuizData;
  batch: PaperBatch;
  translation?: PrintedTranslation;
  language?: string;
}

export function printedReprintGroups(
  quiz: QuizData,
  batches: readonly PaperBatch[],
  translations: readonly (PrintedTranslation | undefined)[] = []
): PaperReprintGroup[] {
  return printedStackOrder(batches).map((batch, i) => {
    const record = batch.printedGroup;
    const translation = translations[i];
    return {
      label: printedGroupLabel(
        record?.number ?? i + 1,
        record?.language,
        !!translation,
        record?.single,
        record?.blank,
        record?.copies
      ),
      quiz: printedGroupQuiz(quiz, record ?? { answerChoices: 'all' }, record),
      batch,
      ...(translation ? { translation } : {}),
      ...(record?.language ? { language: record.language } : {}),
    };
  });
}

export const printedStackOrder = (
  batches: readonly PaperBatch[]
): PaperBatch[] =>
  [...batches].sort(
    (a, b) => (a.printedGroup?.number ?? 0) - (b.printedGroup?.number ?? 0)
  );

export interface PrintedTranslation {
  title?: string;
  language?: string;
  questions: Record<
    string,
    {
      text?: string;
      choices?: Record<string, string>;
      terms?: Record<string, string>;
    }
  >;
}

const zipWords = (
  english: readonly string[],
  localized: readonly string[] | undefined
): Record<string, string> | undefined =>
  localized?.length === english.length &&
  new Set(english).size === english.length
    ? Object.fromEntries(english.map((e, i) => [e, localized[i]]))
    : undefined;

const groupWords = (
  q: QuizQuestion,
  tr: QuestionTranslation
): { choices?: Record<string, string>; terms?: Record<string, string> } => {
  if (q.type === 'Ordering') {
    const choices = zipWords(q.correctAnswer.split('|'), tr.orderingItems);
    return choices ? { choices } : {};
  }
  if (q.type !== 'Matching') return {};
  const pairs = matchingPairs(q.correctAnswer);
  const rights = zipWords(
    pairs.map(([, right]) => right),
    tr.matchingRight
  );
  const extras = zipWords(
    (q.matchingDistractors ?? []).filter(Boolean),
    tr.matchingDistractors
  );
  const terms = zipWords(
    pairs.map(([left]) => left),
    tr.matchingLeft
  );
  const choices = rights ? { ...rights, ...(extras ?? {}) } : undefined;
  return { ...(choices ? { choices } : {}), ...(terms ? { terms } : {}) };
};

const englishChoices = (q: QuizQuestion): string[] | null => {
  if (q.type === 'MC') return singleChoiceOptions(q);
  if (q.type === 'MA') return multiAnswerOptions(q);
  return null;
};

export function printedTranslation(
  quiz: QuizData,
  entries: Readonly<Record<string, QuestionTranslation>>,
  group: Pick<ModificationGroup, 'modifiedQuestions'> & {
    modificationLevel?: 1 | 2;
  },
  title?: string
): PrintedTranslation | undefined {
  const questions: PrintedTranslation['questions'] = {};
  for (const q of quiz.questions) {
    const tr = entries[q.id];
    if (!tr) continue;
    const out: PrintedTranslation['questions'][string] = {};
    const modified = !!modifiedTextFor(q, modificationLevelOf(group));
    if (!modified && tr.text) out.text = tr.text;
    const english = englishChoices(q);
    const localized = tr.choices;
    if (
      english &&
      localized?.length === english.length &&
      new Set(english).size === english.length
    )
      out.choices = Object.fromEntries(
        english.map((e, i) => [e, localized[i]])
      );
    Object.assign(out, groupWords(q, tr));
    if (out.text || out.choices || out.terms) questions[q.id] = out;
  }
  if (Object.keys(questions).length === 0) return undefined;
  return { ...(title ? { title } : {}), questions };
}

export function importStackOrder(
  batch: Pick<PaperBatch, 'id' | 'printedGroup'>,
  assignment: { paperBatchId?: string }
): number {
  if (batch.id === assignment.paperBatchId) return -1;
  if (batch.printedGroup?.blank || batch.printedGroup?.copies)
    return Number.MAX_SAFE_INTEGER;
  return batch.printedGroup?.number ?? 0;
}
