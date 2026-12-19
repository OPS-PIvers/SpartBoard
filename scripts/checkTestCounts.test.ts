import { describe, it, expect } from 'vitest';
import {
  findEmptyTestFiles,
  checkCountFloor,
  validateReport,
  evaluateTarget,
  selectTargets,
} from './checkTestCounts.mjs';

interface FakeFileResult {
  name: string;
  status?: string;
  assertionResults: { status: string }[];
  message?: string;
}

function makeReport(
  overrides: Partial<{
    numTotalTests: number;
    testResults: FakeFileResult[];
  }> = {}
) {
  return {
    numTotalTests: 5,
    testResults: [
      {
        name: '/repo/functions/src/aggregatePlcAssessment.test.ts',
        status: 'passed',
        assertionResults: [
          { status: 'passed' },
          { status: 'passed' },
          { status: 'passed' },
        ],
      },
      {
        name: '/repo/functions/src/detachPlcSyncLinkage.test.ts',
        status: 'passed',
        assertionResults: [{ status: 'passed' }, { status: 'passed' }],
      },
    ],
    ...overrides,
  };
}

describe('findEmptyTestFiles', () => {
  it('finds nothing in a healthy report', () => {
    expect(findEmptyTestFiles(makeReport())).toEqual([]);
  });

  it('flags the #2047 mirrorPlcIndex.test.ts crash-at-import shape', () => {
    const report = makeReport({
      numTotalTests: 5,
      testResults: [
        ...makeReport().testResults,
        {
          name: '/repo/functions/src/mirrorPlcIndex.test.ts',
          status: 'failed',
          assertionResults: [],
          message:
            "ReferenceError: onDocumentWritten is not a module-level mock — Cannot find package 'firebase-functions/v2/firestore'",
        },
      ],
    });

    const flagged = findEmptyTestFiles(report);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].name).toContain('mirrorPlcIndex.test.ts');
    expect(flagged[0].message).toContain('firebase-functions/v2/firestore');
  });

  it('flags a file with no message (the "No test suite found" shape)', () => {
    const report = makeReport({
      testResults: [
        {
          name: '/repo/functions/src/empty.test.ts',
          status: 'failed',
          assertionResults: [],
          message: '',
        },
      ],
    });
    const flagged = findEmptyTestFiles(report);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].message).toContain('no failure message reported');
  });
});

describe('checkCountFloor', () => {
  it('passes when counts meet the baseline', () => {
    const report = makeReport({ numTotalTests: 703 });
    const issues = checkCountFloor(report, { testFiles: 2, tests: 703 });
    expect(issues).toEqual([]);
  });

  it('passes when counts exceed the baseline (growth is always fine)', () => {
    const report = makeReport({ numTotalTests: 800 });
    const issues = checkCountFloor(report, { testFiles: 1, tests: 703 });
    expect(issues).toEqual([]);
  });

  it('flags the "file went invisible" class: file count drops below baseline', () => {
    const report = makeReport({ numTotalTests: 696 });
    const issues = checkCountFloor(report, { testFiles: 37, tests: 703 });
    expect(issues.some((i) => i.includes('test file count dropped to 2'))).toBe(
      true
    );
    expect(issues.some((i) => i.includes('baseline: 37'))).toBe(true);
  });

  it('flags a total test count drop even when file count matches', () => {
    const report = makeReport({ numTotalTests: 3 });
    const issues = checkCountFloor(report, { testFiles: 2, tests: 703 });
    expect(
      issues.some((i) => i.includes('total test count dropped to 3'))
    ).toBe(true);
  });
});

describe('validateReport', () => {
  it('FAILS before: the pre-#2047 shape (crash-at-import file + a count drop) reports issues', () => {
    const report = makeReport({
      numTotalTests: 2, // the 2 healthy files' tests only — the 5 crashed tests never ran
      testResults: [
        ...makeReport().testResults,
        {
          name: '/repo/functions/src/mirrorPlcIndex.test.ts',
          status: 'failed',
          assertionResults: [],
          message: "Cannot find package 'firebase-functions/v2/firestore'",
        },
      ],
    });
    const issues = validateReport(
      report,
      { testFiles: 3, tests: 7 },
      'functions'
    );
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.some((i) => i.includes('mirrorPlcIndex.test.ts'))).toBe(true);
  });

  it('PASSES after: the fixed shape (all files collected, counts at/above baseline) reports no issues', () => {
    const report = makeReport({
      numTotalTests: 7,
      testResults: [
        ...makeReport().testResults,
        {
          name: '/repo/functions/src/mirrorPlcIndex.test.ts',
          status: 'passed',
          assertionResults: [
            { status: 'passed' },
            { status: 'passed' },
            { status: 'passed' },
            { status: 'passed' },
            { status: 'passed' },
          ],
        },
      ],
    });
    const issues = validateReport(
      report,
      { testFiles: 3, tests: 7 },
      'functions'
    );
    expect(issues).toEqual([]);
  });
});

describe('evaluateTarget', () => {
  it('PASSES after: a rules-suite regression is caught once "rules" is evaluated as a target', () => {
    const rulesReport = { numTotalTests: 12, testResults: [] };
    const issues = evaluateTarget(
      {
        label: 'rules',
        reportPath: '/repo/.vitest-reports/rules.json',
        baseline: { testFiles: 44, tests: 1112 },
        optional: true,
      },
      () => true, // report file exists this run
      () => rulesReport
    );
    expect(issues.some((i) => i.includes('test file count dropped to 0'))).toBe(
      true
    );
    expect(
      issues.some((i) => i.includes('total test count dropped to 12'))
    ).toBe(true);
  });

  it('an OPTIONAL missing report (rules, when test:rules was not run) produces no issues', () => {
    const issues = evaluateTarget(
      {
        label: 'rules',
        reportPath: '/repo/.vitest-reports/rules.json',
        baseline: { testFiles: 44, tests: 1112 },
        optional: true,
      },
      () => false, // report file does not exist
      () => {
        throw new Error(
          'readReport must not be called when the report is missing'
        );
      }
    );
    expect(issues).toEqual([]);
  });

  it('a REQUIRED missing report (root/functions) still fails loudly', () => {
    const issues = evaluateTarget(
      {
        label: 'root',
        reportPath: '/repo/.vitest-reports/root.json',
        baseline: { testFiles: 1, tests: 1 },
        // optional omitted -> required, matches root/functions today
      },
      () => false,
      () => {
        throw new Error(
          'readReport must not be called when the report is missing'
        );
      }
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('report not found');
  });

  it('a missing baseline entry fails regardless of optional', () => {
    const issues = evaluateTarget(
      {
        label: 'rules',
        reportPath: '/repo/.vitest-reports/rules.json',
        baseline: undefined,
        optional: true,
      },
      () => true,
      () => ({ numTotalTests: 0, testResults: [] })
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('baseline configuration is missing');
  });
});

describe('selectTargets', () => {
  const allTargets = [
    { label: 'root', reportPath: '/x/root.json', baseline: undefined },
    {
      label: 'functions',
      reportPath: '/x/functions.json',
      baseline: undefined,
    },
    {
      label: 'rules',
      reportPath: '/x/rules.json',
      baseline: undefined,
      optional: true,
    },
  ];

  it('FAILS before: no filter means test:rules would still evaluate root/functions', () => {
    const targets = selectTargets(allTargets, undefined);
    expect(targets.map((t) => t.label)).toEqual(['root', 'functions', 'rules']);
  });

  it('PASSES after: requesting "rules" scopes evaluation to just that target', () => {
    const targets = selectTargets(allTargets, 'rules');
    expect(targets.map((t) => t.label)).toEqual(['rules']);
  });

  it('an unknown requested label throws instead of silently selecting nothing', () => {
    expect(() => selectTargets(allTargets, 'typo-d-label')).toThrow(
      /Unknown checkTestCounts.mjs target "typo-d-label"/
    );
  });
});
