import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join, resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Assign step settings rows come from QuizStepRows (StepRow, StepToggleRow, StepSubRows) so their labels can't drift.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STEP_DIR = 'components/common/library/assignStepper';
const EXTRA = ['components/widgets/MiniApp/components/MiniAppResultsStep.tsx'];
// The Modifications editor marks settings that differ from the class with its own row (ModificationRow).
const SKIP = new Set([
  'QuizStepRows.tsx',
  'AssignStep.tsx',
  'ModificationGroupsStep.tsx',
  'ModificationsView.tsx',
  'SupportsEditor.tsx',
  'QuestionsMenu.tsx',
  'StudentPickMenu.tsx',
]);

const stepFiles = (): string[] => [
  ...readdirSync(join(repoRoot, STEP_DIR))
    .filter(
      (name) =>
        name.endsWith('.tsx') &&
        !/\.(dev|test)\.tsx$/.test(name) &&
        !SKIP.has(name)
    )
    .map((name) => `${STEP_DIR}/${name}`),
  ...EXTRA,
];

const RULES: { name: string; pattern: RegExp }[] = [
  {
    name: 'imports Toggle directly (use StepToggleRow)',
    pattern: /from '@\/components\/common\/Toggle'/,
  },
  {
    name: 'hand-builds a row label (use StepRow)',
    pattern:
      /<(span|label)[^>]*text-sm font-(bold|medium) text-(brand-blue-dark|slate-700)/,
  },
  {
    name: 'hand-builds nested rows (use StepSubRows)',
    pattern: /border-l-2/,
  },
];

describe('assign step rows', () => {
  it('finds the step files', () => {
    expect(stepFiles().length).toBeGreaterThan(10);
  });

  it('uses the shared row components', () => {
    const problems: string[] = [];
    for (const rel of stepFiles()) {
      const src = readFileSync(join(repoRoot, rel), 'utf8');
      for (const rule of RULES) {
        if (rule.pattern.test(src)) problems.push(`${rel} ${rule.name}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
