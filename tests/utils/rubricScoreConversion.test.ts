import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Rubric, WrittenAnswerGrade } from '@/types';
import {
  applyRubricEdit,
  plainScale,
  rescoreRubricGrades,
  rubricConverts,
  rubricPointsChanged,
  rubricScoreToScore,
  rubricScoresToScore,
  rubricTotalPoints,
  scaleRows,
  withFittedScale,
} from '@/utils/rubricPoints';
import { convertRubricTemplate } from '@/utils/rubricGuide';
import { fitScale } from '@/functions/src/mcp/rubricTools';
import { buildRubricPrintDocument } from '@/utils/rubricPrint';
import { validateRubric } from '@/utils/rubricValidate';
import { parseRubric } from '@/utils/rubricParse';
import {
  rubricScoreToScoreOf,
  rubricTotalPointsOf,
} from '@/functions/src/rubricScore';

const level = (id: string, points: number) => ({ id, label: id, points });

/** Four criteria of 0..10: a 40-point levels rubric. */
const levelsRubric = (extra: Partial<Rubric> = {}): Rubric => ({
  id: 'r1',
  title: 'Essay',
  criteria: ['a', 'b', 'c', 'd'].map((id) => ({
    id,
    name: id,
    levels: [level(`${id}0`, 0), level(`${id}5`, 5), level(`${id}10`, 10)],
  })),
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

/** Six one-point parts: the DBQ guide. */
const guide = (extra: Partial<Rubric> = {}): Rubric => ({
  id: 'g1',
  title: 'DBQ',
  criteria: [1, 2, 3, 4, 5, 6].map((n) => ({
    id: `p${n}`,
    name: `Part ${n}`,
    levels: [level(`p${n}-0`, 0), level(`p${n}-1`, 1)],
    guide: { examples: [] },
  })),
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const DBQ_SCALE = [60, 75, 80, 85, 90, 95, 100];

/** One 1-to-4 proficiency category: a Levels rubric with no 0 level. */
const proficiency = (extra: Partial<Rubric> = {}): Rubric => ({
  id: 'p1',
  title: 'Proficiency',
  criteria: [
    {
      id: 'c',
      name: 'Claim',
      levels: [1, 2, 3, 4].map((n) => level(`c${n}`, n)),
    },
  ],
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const PROFICIENCY_SCALE = [0, 50, 75, 85, 100];

const grade = (
  pointsAwarded: number,
  picks: Array<[string, string, number]>
): WrittenAnswerGrade => ({
  pointsAwarded,
  rubricScores: picks.map(([criterionId, levelId, points]) => ({
    criterionId,
    levelId,
    points,
  })),
  gradedBy: 't',
  gradedAt: 1,
});

describe('Total points', () => {
  it('follows the criteria total until a teacher types one', () => {
    expect(rubricTotalPoints(levelsRubric())).toBe(40);
    expect(rubricTotalPoints(levelsRubric({ totalPoints: 20 }))).toBe(20);
    expect(rubricConverts(levelsRubric())).toBe(false);
    expect(rubricConverts(levelsRubric({ totalPoints: 40 }))).toBe(false);
  });

  it('ignores a total that is not a whole number of 1 or more', () => {
    expect(rubricTotalPoints(levelsRubric({ totalPoints: 0 }))).toBe(40);
    expect(rubricTotalPoints(levelsRubric({ totalPoints: 12.5 }))).toBe(40);
    expect(validateRubric(levelsRubric({ totalPoints: 12.5 }))).toContain(
      'Total points must be a whole number of 1 or more.'
    );
    expect(validateRubric(levelsRubric({ totalPoints: 20 }))).toEqual([]);
  });

  it('keeps the same percent: 34 of 40 is 17 of 20 and 12.75 of 15', () => {
    expect(rubricScoreToScore(levelsRubric({ totalPoints: 20 }), 34)).toBe(17);
    expect(rubricScoreToScore(levelsRubric({ totalPoints: 15 }), 34)).toBe(
      12.75
    );
    expect(rubricScoreToScore(levelsRubric(), 34)).toBe(34);
  });

  it('sets a rubric question to the Total points on edit', () => {
    const before = levelsRubric();
    const after = levelsRubric({ totalPoints: 20 });
    const edit = applyRubricEdit(
      [{ rubricId: 'r1', rubricSnapshot: before, points: 40 }],
      after
    );
    expect(edit.questions[0].points).toBe(20);
    expect(rubricPointsChanged(before, after)).toBe(true);
  });

  it('survives a stored copy being read back', () => {
    const parsed = parseRubric({ ...levelsRubric({ totalPoints: 20 }) });
    expect(parsed?.totalPoints).toBe(20);
    expect(
      parseRubric({ ...levelsRubric(), totalPoints: 'x' })
    ).not.toHaveProperty('totalPoints');
  });
});

describe('Scale', () => {
  it('scores 5 of 6 as 19 of 20 on the DBQ guide', () => {
    const r = guide({ scale: DBQ_SCALE, totalPoints: 20 });
    expect(rubricScoreToScore(r, 5)).toBe(19);
    expect(rubricScoreToScore(r, 6)).toBe(20);
    expect(rubricScoreToScore(r, 0)).toBe(12);
  });

  it('is 0 until a level is picked', () => {
    const r = guide({ scale: DBQ_SCALE, totalPoints: 20 });
    expect(rubricScoresToScore(r, [])).toBe(0);
    expect(rubricScoresToScore(r, undefined)).toBe(0);
  });

  it('is ignored when its length is wrong', () => {
    expect(rubricScoreToScore(levelsRubric({ scale: DBQ_SCALE }), 34)).toBe(34);
    expect(rubricScoreToScore(guide({ scale: [0, 100] }), 3)).toBe(3);
  });

  it('converts a Levels rubric the same way as a scoring guide', () => {
    const r = proficiency({ scale: PROFICIENCY_SCALE, totalPoints: 10 });
    expect(rubricConverts(r)).toBe(true);
    expect(rubricScoreToScore(r, 2)).toBe(7.5);
    expect(rubricScoreToScore(r, 4)).toBe(10);
    expect(rubricScoreToScore(r, 3.5)).toBe(9.25);
    expect(rubricScoresToScore(r, [])).toBe(0);
    // Without Total points the Score is out of the criteria total.
    expect(
      rubricScoreToScore(proficiency({ scale: PROFICIENCY_SCALE }), 1)
    ).toBe(2);
  });
});

describe('Scale upkeep', () => {
  it('starts at plain percent, so adding a scale changes no Score', () => {
    const r = guide({ totalPoints: 20 });
    const scaled = { ...r, scale: plainScale(6) };
    for (let n = 0; n <= 6; n++)
      expect(rubricScoreToScore(scaled, n)).toBe(rubricScoreToScore(r, n));
  });

  it('keeps rows that still fit when a part is added, and drops extras when one is removed', () => {
    const six = guide({ scale: DBQ_SCALE });
    const seven: Rubric = {
      ...six,
      criteria: [
        ...six.criteria,
        {
          id: 'p7',
          name: 'Part 7',
          levels: [level('p7-0', 0), level('p7-1', 1)],
          guide: { examples: [] },
        },
      ],
    };
    expect(scaleRows(seven)).toEqual([...DBQ_SCALE, 100]);
    expect(withFittedScale(seven).scale).toEqual([...DBQ_SCALE, 100]);
    const five: Rubric = { ...six, criteria: six.criteria.slice(0, 5) };
    expect(withFittedScale(five).scale).toEqual(DBQ_SCALE.slice(0, 6));
    expect(fitScale(DBQ_SCALE, seven.criteria)).toEqual(
      withFittedScale(seven).scale
    );
  });

  it('is removed on a switch to levels unless Levels may keep it', () => {
    const switched = convertRubricTemplate(guide({ scale: DBQ_SCALE }), false);
    expect(switched).not.toHaveProperty('scale');
    const kept = convertRubricTemplate(
      guide({ scale: DBQ_SCALE }),
      false,
      true
    );
    expect(kept.scale).toEqual(DBQ_SCALE);
    expect(rubricScoreToScore(kept, 5)).toBe(5.7);
  });

  it('fits a Levels rubric the same way on client and server', () => {
    const fitted = withFittedScale(levelsRubric({ scale: DBQ_SCALE }));
    expect(fitted.scale).toHaveLength(41);
    expect(fitted.scale?.slice(0, 7)).toEqual(DBQ_SCALE);
    expect(fitted.scale?.[40]).toBe(100);
    expect(fitScale(DBQ_SCALE, levelsRubric().criteria)).toEqual(fitted.scale);
    expect(validateRubric(fitted)).toContain(
      "Scale: 7 of 40 can't be worth less than 6 of 40."
    );
  });

  it('names the row that breaks a rule', () => {
    expect(
      validateRubric(guide({ scale: [60, 75, 80, 85, 90, 95, 101] }))
    ).toContain('Scale: 6 of 6 must be between 0% and 100%.');
    expect(
      validateRubric(guide({ scale: [60, 75, 70, 85, 90, 95, 100] }))
    ).toContain("Scale: 2 of 6 can't be worth less than 1 of 6.");
    expect(
      validateRubric(guide({ scale: [60, 75, 80, 85, 90, 95, 95] }))
    ).toEqual([]);
  });

  it('prints with the scoring guide', () => {
    const doc = buildRubricPrintDocument(
      guide({ scale: DBQ_SCALE, totalPoints: 20 }),
      'high-first'
    );
    expect(doc.body).toContain('<td>5 / 6</td><td>95%</td><td>19 / 20</td>');
    expect(buildRubricPrintDocument(guide(), 'high-first').body).not.toContain(
      'class="scale"'
    );
  });

  it('prints with a Levels rubric', () => {
    const doc = buildRubricPrintDocument(
      proficiency({ scale: PROFICIENCY_SCALE, totalPoints: 10 }),
      'high-first'
    );
    expect(doc.body).toContain('<td>2 / 4</td><td>75%</td><td>7.5 / 10</td>');
  });
});

describe('recalculating graded answers', () => {
  const picks: Array<[string, string, number]> = [
    ['a', 'a10', 10],
    ['b', 'b10', 10],
    ['c', 'c10', 10],
    ['d', 'd5', 5],
  ];

  it('moves a rubric-derived Score to the new Total points', () => {
    const out = rescoreRubricGrades(
      levelsRubric(),
      levelsRubric({ totalPoints: 20 }),
      { q1: grade(35, picks) }
    );
    expect(out).toHaveLength(1);
    expect(out[0][1].pointsAwarded).toBe(17.5);
    expect(out[0][1].rubricScores).toEqual(grade(35, picks).rubricScores);
  });

  it('leaves a typed Score alone', () => {
    const out = rescoreRubricGrades(
      levelsRubric(),
      levelsRubric({ totalPoints: 20 }),
      { q1: grade(31, picks) }
    );
    expect(out).toEqual([]);
  });

  it('corrects a plain level sum written against a converting rubric', () => {
    const r = levelsRubric({ totalPoints: 20 });
    const out = rescoreRubricGrades(
      r,
      { ...r, totalPoints: 10 },
      { q1: grade(35, picks) }
    );
    expect(out[0][1].pointsAwarded).toBe(8.75);
  });

  it('returns to the level sum when Total points is cleared', () => {
    const out = rescoreRubricGrades(
      levelsRubric({ totalPoints: 20 }),
      levelsRubric(),
      { q1: grade(17.5, picks) }
    );
    expect(out[0][1].pointsAwarded).toBe(35);
  });
});

describe('server mirror', () => {
  it('matches the client conversion', () => {
    const rubrics = [
      levelsRubric(),
      levelsRubric({ totalPoints: 20 }),
      levelsRubric({ totalPoints: 15 }),
      guide(),
      guide({ scale: DBQ_SCALE }),
      guide({ scale: DBQ_SCALE, totalPoints: 20 }),
      guide({ scale: [0, 100], totalPoints: 7 }),
      proficiency({ scale: PROFICIENCY_SCALE }),
      proficiency({ scale: PROFICIENCY_SCALE, totalPoints: 10 }),
      levelsRubric({ scale: plainScale(40).map((p) => Math.min(100, p + 10)) }),
    ];
    for (const r of rubrics) {
      expect(rubricTotalPointsOf(r)).toBe(rubricTotalPoints(r));
      for (const n of [0, 1, 2.5, 5, 6, 34, 40, 99])
        expect(rubricScoreToScoreOf(r, n)).toBe(rubricScoreToScore(r, n));
    }
  });
});

describe('one conversion', () => {
  // Fallbacks that read a saved grade without its rubric; a new caller converts through the helpers instead.
  const ALLOWED = new Set([
    'utils/rubricPoints.ts',
    'utils/gradeDraft.ts',
    'utils/writingGrading.ts',
    'utils/writingResultsExport.ts',
    'components/quiz/QuizStudentApp.tsx',
    'components/widgets/QuizWidget/components/RubricGradingPanel.tsx',
    'components/widgets/QuizWidget/components/results/StudentAnswerLine.tsx',
  ]);
  const walk = (dir: string, out: string[] = []): string[] => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, out);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
        out.push(path);
    }
    return out;
  };

  it('sums picked levels only where listed', () => {
    const offenders = ['components', 'hooks', 'utils', 'context']
      .flatMap((d) => walk(d))
      .map((p) => p.replace(/\\/g, '/'))
      .filter(
        (p) =>
          !ALLOWED.has(p) &&
          readFileSync(p, 'utf8').includes('sumRubricScorePoints')
      );
    expect(offenders).toEqual([]);
  });
});
