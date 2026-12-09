import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Fails when new code reads a paper stack's recorded letters directly; a recorded order is not always what students read.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const FIX = [
  "A stack's recorded choiceOrder is not always the order students lettered from (a Responses only stack recorded a shuffle that never printed).",
  'Read letters through printedOptionsFor / printedChoiceOrder in utils/paperImportPlan.ts, which knows every print mode.',
  'If this read really needs the raw record (printing the stack itself, a planner, a migration), add it below with its reason and cover the mode in tests/utils/paperLetterOrder.test.ts.',
].join('\n');

// Raw `.choiceOrder` reads allowed, per file.
const ALLOWED: Record<string, number> = {
  // The first print: what it reads is what it prints.
  'components/widgets/QuizWidget/components/PaperPrintModal.tsx': 4,
  // Stub check: a batch with no record needs a bubbled key.
  'components/widgets/QuizWidget/components/PaperImportModal.tsx': 1,
  // Reprints of a stack print its own record; responses-only reprints print no options.
  'components/widgets/QuizWidget/components/PaperReprintModal.tsx': 2,
  // Passes the record only where it matches the read order (readsThroughEditorOrder).
  'components/widgets/QuizWidget/components/ResultsPrintModal.tsx': 2,
  // Server planner output, printed on the same teammate stack.
  'functions/src/createTeammatePaperBatch.ts': 1,
  // Save check on a staff copy's record against the served options; reads no letters.
  'functions/src/supportStaff/paperCopyBatch.ts': 1,
  // Own-test rewording, whose record is already the editor order.
  'functions/src/paperRewordSync.ts': 1,
  // The one place that turns a record into what students read.
  'utils/paperImportPlan.ts': 3,
  // Reprint blocker compares question ids only.
  'utils/paperReprint.ts': 2,
  // Fallback for answers scanned before a rewording.
  'utils/paperSheetReprint.ts': 1,
  // Planner input: the teacher's own printed paper.
  'utils/paperSheetPlan.ts': 1,
  // Drilldown option list, handed printedChoiceOrder by its callers.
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
    // git grep exits 1 when nothing matches.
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
