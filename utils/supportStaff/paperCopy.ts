// One student's paper copy from Caseload, printed through the teacher's own print dialog (CASELOAD_REDESIGN.md C9).
import { modificationLevelOf } from '@/utils/quizModificationLevels';
import type {
  ClassRoster,
  QuizAnswerImage,
  QuizData,
  QuizPublicQuestion,
  QuizQuestion,
} from '@/types';
import {
  applyHiddenOptions,
  applyModifiedRubric,
  applyModifiedWording,
  applyStudentVersion,
  withStudentVersionStimuli,
} from '@/utils/quizOverrideServing';
import { FIB_BLANK_SEP } from '@/utils/quizFibBlanks';
import {
  printedGroupForPrint,
  studentCopyPick,
} from '@/utils/paperPrintedVersions';
import type { PrintedGroupPick } from '@/components/common/library/assignStepper/modificationGroups';
import type { PaperPrintGroup } from '@/components/widgets/QuizWidget/components/PaperPrintModal';
import { lastFirst } from '@/utils/studentName';
import type { CaseloadPaperCopy } from './caseload';

const pictures = (
  texts: readonly string[] | undefined,
  urls: readonly string[] | undefined
): QuizAnswerImage[] =>
  (texts ?? []).flatMap((text, i) =>
    urls?.[i] ? [{ text, url: urls[i] }] : []
  );

/** A served question in the shape the print reads; paper letters options by their set, so the first served choice stands in for the key. */
function printQuestion(q: QuizPublicQuestion): QuizQuestion {
  const base = {
    id: q.id,
    type: q.type,
    text: q.text,
    timeLimit: q.timeLimit,
    ...(q.stimulusIds ? { stimulusIds: q.stimulusIds } : {}),
    ...(q.keepOptionOrder ? { keepOptionOrder: true } : {}),
    ...(q.imageOnlyAnswers ? { imageOnlyAnswers: q.imageOnlyAnswers } : {}),
    ...(typeof q.points === 'number' ? { points: q.points } : {}),
    ...(q.rubricSnapshot ? { rubricSnapshot: q.rubricSnapshot } : {}),
    ...(q.recording ? { recording: q.recording } : {}),
    ...(q.blankType ? { blankType: q.blankType } : {}),
    ...(q.blankChoices ? { blankChoices: q.blankChoices } : {}),
    ...(q.wordBank ? { wordBank: q.wordBank } : {}),
    ...(q.wordBankReuse ? { wordBankReuse: true } : {}),
  };
  if (q.type === 'Matching') {
    const left = q.matchingLeft ?? [];
    const right = q.matchingRight ?? [];
    const termImages = pictures(left, q.matchingLeftImages);
    const answerImages = pictures(right, q.matchingRightImages);
    return {
      ...base,
      correctAnswer: left.map((l, i) => `${l}:${right[i] ?? ''}`).join('|'),
      incorrectAnswers: [],
      matchingDistractors: right.slice(left.length),
      ...(termImages.length ? { matchingTermImages: termImages } : {}),
      ...(answerImages.length ? { answerImages } : {}),
    };
  }
  if (q.type === 'Ordering')
    return {
      ...base,
      correctAnswer: (q.orderingItems ?? []).join('|'),
      incorrectAnswers: [],
      ...(q.orderingImages ? { orderingImages: q.orderingImages } : {}),
    };
  if (q.type === 'FIB')
    return {
      ...base,
      correctAnswer:
        (q.blankCount ?? 0) >= 2
          ? new Array<string>(q.blankCount ?? 0).fill('').join(FIB_BLANK_SEP)
          : '',
      incorrectAnswers: [],
    };
  const choices = q.choices ?? [];
  const answerImages = pictures(choices, q.choiceImages);
  return {
    ...base,
    correctAnswer: choices[0] ?? '',
    incorrectAnswers: choices.slice(1),
    ...(answerImages.length ? { answerImages } : {}),
  };
}

/** The quiz as this student is served it: their hidden choices, modified wording and Student versions. */
export function caseloadPaperQuiz(copy: CaseloadPaperCopy): QuizData {
  const modified = modificationLevelOf(copy.override);
  const questions = copy.questions.map((raw) =>
    printQuestion(
      applyStudentVersion(
        applyModifiedRubric(
          applyHiddenOptions(
            applyModifiedWording(raw, modified),
            copy.override.hiddenOptionIdsByQuestion
          ),
          modified
        ),
        copy.studentVersions
      )
    )
  );
  return {
    id: copy.quizId,
    title: copy.title,
    questions,
    stimuli: withStudentVersionStimuli(copy.stimuli, copy.studentVersions),
    createdAt: 0,
    updatedAt: 0,
  };
}

/** The teacher's own one-student copy pick, carrying this student's modifications. */
export function caseloadCopyPick(copy: CaseloadPaperCopy): PrintedGroupPick {
  return studentCopyPick(
    { rosterId: copy.seat.rosterId, studentId: copy.seat.studentId },
    copy.override
  );
}

/** The print dialog's group for this student, named as the teacher's copy names them. */
export function caseloadCopyGroup(
  copy: CaseloadPaperCopy,
  pick: PrintedGroupPick
): PaperPrintGroup {
  const base = printedGroupForPrint(pick);
  return {
    ...base,
    label: lastFirst(copy.seat),
    ...(pick.questionIds ? { servedQuestionIds: pick.questionIds } : {}),
  };
}

/** The one class list row the dialog seats. */
export function caseloadCopyRosters(copy: CaseloadPaperCopy): ClassRoster[] {
  const { rosterId, studentId, firstName, lastName } = copy.seat;
  return [
    {
      id: rosterId,
      name: copy.className,
      driveFileId: null,
      studentCount: 1,
      createdAt: 0,
      students: [{ id: studentId, firstName, lastName, pin: '' }],
    },
  ];
}
