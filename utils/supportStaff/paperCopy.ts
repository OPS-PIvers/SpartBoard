// One student's printed copy of a quiz, as that student is served it (CASELOAD_REDESIGN.md C9).
import type { PaperTestJob, PaperTestQuestion } from '@/utils/paperTestPrint';
import {
  applyHiddenOptions,
  applyModifiedWording,
  applyStudentVersion,
} from '@/utils/quizOverrideServing';
import type { CaseloadPaperCopy } from './caseload';
import {
  paperBlankTestStimuli,
  publicPaperBlankBanks,
} from '@/utils/paperBlankChoices';
import { paperPrintWords } from '@/utils/paperPrintWords';
import { letteredBlanks } from '@/utils/paperWritten';

export function paperCopyJob(copy: CaseloadPaperCopy): PaperTestJob {
  const words = paperPrintWords();
  const questions = copy.questions.map((raw, i): PaperTestQuestion => {
    const q = applyStudentVersion(
      applyHiddenOptions(
        applyModifiedWording(raw, copy.override.modifiedQuestions),
        copy.override.hiddenOptionIdsByQuestion
      ),
      copy.studentVersions
    );
    const banks = publicPaperBlankBanks(q, words);
    const base = {
      row: i + 1,
      text: q.type === 'FIB' ? letteredBlanks(q.text) : q.text,
      ...(banks.length ? { stimuli: paperBlankTestStimuli(banks) } : {}),
    };
    if (q.type === 'Matching')
      return {
        ...base,
        group: 'match',
        terms: q.matchingLeft ?? [],
        choices: q.matchingRight ?? [],
      };
    if (q.type === 'Ordering')
      return { ...base, choices: q.orderingItems ?? [] };
    return { ...base, choices: q.choices ?? [] };
  });
  return { quizTitle: copy.title, questions };
}
