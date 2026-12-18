import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const FIX = [
  "A stack's recorded choiceOrder is not always the order students lettered from (a Responses only stack recorded a shuffle that never printed).",
  'Read letters through printedOptionsFor / printedChoiceOrder in utils/paperImportPlan.ts, which knows every print mode.',
  'If this read really needs the raw record (printing the stack itself, a planner, a migration), add it below with its reason and cover the mode in tests/utils/paperLetterOrder.test.ts.',
].join('\n');

const ALLOWED: Record<string, number> = {
  'components/widgets/QuizWidget/components/PaperPrintModal.tsx': 4,
  'components/widgets/QuizWidget/components/PaperImportModal.tsx': 1,
  'components/widgets/QuizWidget/components/PaperReprintModal.tsx': 2,
  'components/widgets/QuizWidget/components/ResultsPrintModal.tsx': 2,
  'functions/src/createTeammatePaperBatch.ts': 1,
  'functions/src/supportStaff/paperCopyBatch.ts': 1,
  'functions/src/paperRewordSync.ts': 1,
  'utils/paperImportPlan.ts': 3,
  'utils/paperReprint.ts': 2,
  'utils/paperSheetReprint.ts': 1,
  'utils/paperSheetPlan.ts': 1,
  'utils/quizStudentDrilldown.ts': 1,
};

function counts(): Record<string, number> {
  let out = '';
  try {
    out = execFileSync(
      'git',
      [
        'grep',
        '-c',
        '-E',
        '\\.choiceOrder\\b',
        '--',
        '*.ts',
        '*.tsx',
        ':!*.test.ts',
        ':!*.test.tsx',
        ':!tests/',
        ':!components/dev/',
      ],
      { cwd: repoRoot, encoding: 'utf8' }
    );
  } catch (err) {
    if ((err as { status?: number }).status !== 1) throw err;
  }
  const found: Record<string, number> = {};
  for (const line of out.split('\n').filter(Boolean)) {
    const i = line.lastIndexOf(':');
    found[line.slice(0, i)] = Number(line.slice(i + 1));
  }
  return found;
}

describe('paper choiceOrder readers', () => {
  it('reads recorded letters only through the print-mode-aware helpers', () => {
    const found = counts();
    const extra = Object.entries(found).filter(
      ([file, n]) => n > (ALLOWED[file] ?? 0)
    );
    expect(
      extra,
      `${extra.map(([f, n]) => `${f}: ${n}`).join('\n')}\n\n${FIX}`
    ).toEqual([]);
  });

  it('keeps the allowlist tight', () => {
    const found = counts();
    const stale = Object.entries(ALLOWED).filter(
      ([file, n]) => (found[file] ?? 0) < n
    );
    expect(
      stale,
      'Lower these counts in tests/paperChoiceOrderReaders.static.test.ts.'
    ).toEqual([]);
  });
});
