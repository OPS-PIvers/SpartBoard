import { describe, it, expect } from 'vitest';
import type { QuizQuestion, QuizResponse } from '@/types';
import { NOT_CHOSEN } from '@/types';
import {
  computeStudentDrilldown,
  showsMissedKey,
} from '@/utils/quizStudentDrilldown';
import { makeQuestionGradeFn } from '@/utils/quizQuestionStats';
import { buildStudentReportHtml } from '@/utils/quizStudentReportPrint';

const q = (
  id: string,
  type: QuizQuestion['type'],
  correctAnswer: string,
  extra: Partial<QuizQuestion> = {}
): QuizQuestion => ({
  id,
  type,
  text: `Question ${id}`,
  correctAnswer,
  incorrectAnswers: [],
  timeLimit: 0,
  points: 1,
  ...extra,
});

const response = (
  answers: Record<string, string>,
  extra: Partial<QuizResponse> = {}
): QuizResponse =>
  ({
    studentUid: 's1',
    _responseKey: 's1',
    status: 'completed',
    submittedAt: 1,
    tabSwitchWarnings: 0,
    answers: Object.entries(answers).map(([questionId, answer]) => ({
      questionId,
      answer,
      answeredAt: 1,
    })),
    ...extra,
  }) as unknown as QuizResponse;

describe('computeStudentDrilldown', () => {
  it('shows an extra answer only when the pick feature is on', () => {
    const r = {
      ...response({ q1: 'Paris' }),
      [NOT_CHOSEN]: ['q1'],
    } as unknown as QuizResponse;
    const questions = [q('q1', 'FIB', 'Paris')];
    const off = computeStudentDrilldown(questions, r).lines[0];
    expect([off.mark, off.answerText]).toEqual(['notChosen', '']);
    const on = computeStudentDrilldown(questions, r, undefined, {
      showExtraAnswers: true,
    }).lines[0];
    expect([on.mark, on.answerText]).toEqual(['notChosen', 'Paris']);
  });

  it('marks MC and FIB answers and shows the key under a wrong one', () => {
    const d = computeStudentDrilldown(
      [
        q('q1', 'MC', 'Paris', { incorrectAnswers: ['Rome'] }),
        q('q2', 'FIB', 'blue', { points: 2 }),
      ],
      response({ q1: 'Rome', q2: 'Blue' })
    );
    expect(d.lines.map((l) => [l.number, l.mark, l.answerText])).toEqual([
      [1, 'incorrect', 'Rome'],
      [2, 'correct', 'Blue'],
    ]);
    // The key rides on every auto-graded line; the screen shows it only when missed.
    expect(d.lines[0].correctAnswerText).toBe('Paris');
    expect(d.lines[1].correctAnswerText).toBe('blue');
    expect(d.lines.map(showsMissedKey)).toEqual([true, false]);
    expect([d.pointsEarned, d.pointsMax, d.percent]).toEqual([2, 3, 67]);
  });

  it('grades a translated FIB answer through the bound grade function', () => {
    const fib = q('q1', 'FIB', 'dog');
    const r = response({ q1: 'perro' });
    expect(computeStudentDrilldown([fib], r).lines[0].mark).toBe('incorrect');
    const gradeFn = makeQuestionGradeFn({
      answers: { q1: { es: ['perro'] } },
      overridesByStudentUid: { s1: { language: 'es' } },
    });
    expect(computeStudentDrilldown([fib], r, gradeFn).lines[0].mark).toBe(
      'correct'
    );
  });

  it('renders Matching and Ordering answers readably with partial credit', () => {
    const d = computeStudentDrilldown(
      [
        q('m', 'Matching', 'cat:meow|dog:woof', { allowPartialCredit: true }),
        q('o', 'Ordering', 'a|b|c'),
      ],
      response({ m: 'cat:meow|dog:meow', o: 'b|a|c' })
    );
    const [m, o] = d.lines;
    expect(m.mark).toBe('partial');
    expect(m.pointsEarned).toBeCloseTo(0.5);
    expect(m.answerText).toBe('cat → meow; dog → meow');
    expect(m.correctAnswerText).toBe('cat → meow; dog → woof');
    expect(o.mark).toBe('incorrect');
    expect(o.answerText).toBe('1. b; 2. a; 3. c');
    expect(o.correctAnswerText).toBe('1. a; 2. b; 3. c');
  });

  it('lists only the questions a bank quiz served, as the student saw them', () => {
    const d = computeStudentDrilldown(
      [q('q1', 'MC', 'a'), q('q2', 'MC', 'b'), q('q3', 'MC', 'c')],
      response({ q3: 'c' }, { servedQuestionIds: ['q3', 'q1'] }),
      undefined,
      { drawOrder: true }
    );
    expect(d.lines.map((l) => [l.questionId, l.number, l.mark])).toEqual([
      ['q3', 1, 'correct'],
      ['q1', 2, 'noAnswer'],
    ]);
    expect(d.pointsMax).toBe(2);
  });

  it('marks an ungraded written answer as provisional and a graded one by points', () => {
    const written = q('w', 'free-response', '', { points: 4 });
    const ungraded = computeStudentDrilldown(
      [written],
      response({ w: '<p>My <b>essay</b></p>' })
    );
    expect(ungraded.lines[0]).toMatchObject({
      mark: 'ungraded',
      manual: true,
      answerText: 'My essay',
      correctAnswerText: null,
    });
    expect(ungraded.provisional).toBe(true);

    const spaced = computeStudentDrilldown(
      [written],
      response({ w: 'Here is my response.&nbsp; Done &amp; dusted' })
    );
    expect(spaced.lines[0].answerText).toBe(
      'Here is my response.  Done & dusted'
    );

    const graded = computeStudentDrilldown(
      [written],
      response(
        { w: 'An answer' },
        {
          grading: {
            w: { pointsAwarded: 3, gradedAt: 1, gradedBy: 't' },
          },
        }
      )
    );
    expect(graded.lines[0]).toMatchObject({
      mark: 'partial',
      pointsEarned: 3,
      pointsMax: 4,
      correctAnswerText: null,
    });
    expect(graded.provisional).toBe(false);
  });

  it('takes an excused recording out of the denominator', () => {
    const spoken = q('s', 'free-response', '', {
      points: 5,
      recording: { mode: 'audio' },
    } as unknown as Partial<QuizQuestion>);
    const d = computeStudentDrilldown(
      [spoken, q('q1', 'MC', 'a')],
      response(
        { q1: 'a' },
        {
          grading: {
            s: { pointsAwarded: 0, excused: true, gradedAt: 1, gradedBy: 't' },
          },
        }
      )
    );
    expect(d.lines[0].mark).toBe('excused');
    expect(d.lines[0].pointsMax).toBe(0);
    expect(d.percent).toBe(100);
  });
});

describe('computeStudentDrilldown — print data', () => {
  it('lists every MC option with the pick and the key, in the paper order when given', () => {
    const mc = q('q1', 'MC', 'Paris', { incorrectAnswers: ['Rome', 'Oslo'] });
    const online = computeStudentDrilldown([mc], response({ q1: 'rome' }));
    const opts = online.lines[0].options ?? [];
    expect(opts.map((o) => o.text).sort()).toEqual(['Oslo', 'Paris', 'Rome']);
    expect(opts.find((o) => o.picked)?.text).toBe('Rome');
    expect(opts.find((o) => o.correct)?.text).toBe('Paris');

    const paper = computeStudentDrilldown(
      [mc],
      response({ q1: 'Rome' }),
      undefined,
      { choiceOrder: { q1: ['Oslo', 'Rome', 'Paris'] } }
    );
    expect(paper.lines[0].options?.map((o) => o.text)).toEqual([
      'Oslo',
      'Rome',
      'Paris',
    ]);
  });

  it('prints the online option order the same for every student', () => {
    const mc = q('q1', 'MC', 'a', { incorrectAnswers: ['b', 'c', 'd'] });
    const order = (uid: string) =>
      computeStudentDrilldown(
        [mc],
        response({ q1: 'b' }, { studentUid: uid })
      ).lines[0].options?.map((o) => o.text);
    expect(order('s1')).toEqual(order('s2'));
  });

  it('lists every MA option with each pick and the key, readable answer text', () => {
    const ma = q('q1', 'MA', 'A|C', {
      incorrectAnswers: ['B', 'D'],
      allowPartialCredit: true,
    });
    const d = computeStudentDrilldown([ma], response({ q1: 'a|B' }));
    const line = d.lines[0];
    const opts = line.options ?? [];
    expect(opts.map((o) => o.text).sort()).toEqual(['A', 'B', 'C', 'D']);
    expect(
      opts
        .filter((o) => o.picked)
        .map((o) => o.text)
        .sort()
    ).toEqual(['A', 'B']);
    expect(
      opts
        .filter((o) => o.correct)
        .map((o) => o.text)
        .sort()
    ).toEqual(['A', 'C']);
    expect(line.answerText).toBe('a; B');
    expect(line.correctAnswerText).toBe('A; C');
    // 1/2 right − 1/2 wrong = 0.
    expect([line.mark, line.pointsEarned]).toEqual(['incorrect', 0]);
  });

  it('breaks Matching into pairs and keeps both Ordering sequences', () => {
    const d = computeStudentDrilldown(
      [
        q('m', 'Matching', 'cat:meow|dog:woof', { allowPartialCredit: true }),
        q('o', 'Ordering', 'a|b|c'),
      ],
      response({ m: 'cat:MEOW|dog:meow', o: 'b|a|c' })
    );
    expect(d.lines[0].pairs).toEqual([
      { term: 'cat', given: 'MEOW', expected: 'meow', correct: true },
      { term: 'dog', given: 'meow', expected: 'woof', correct: false },
    ]);
    expect(d.lines[1].order).toEqual({
      given: ['b', 'a', 'c'],
      expected: ['a', 'b', 'c'],
    });
  });

  it('carries the written grade, rubric, formatted answer and submitted date', () => {
    const rubric = {
      id: 'r',
      title: 'R',
      criteria: [],
      createdAt: 1,
      updatedAt: 1,
    };
    const written = q('w', 'free-response', '', {
      points: 4,
      rubricSnapshot: rubric,
      stimulusIds: ['s1'],
    });
    const grade = {
      pointsAwarded: 3,
      gradingSnapshot: '<p>Snap</p>',
      gradedAt: 1,
      gradedBy: 't',
    };
    const d = computeStudentDrilldown(
      [written],
      response(
        { w: '<p>My <b>essay</b></p>' },
        {
          submittedAt: 500,
          grading: { w: grade },
        }
      )
    );
    expect(d.submittedAt).toBe(500);
    expect(d.lines[0]).toMatchObject({
      answerHtml: '<p>Snap</p>',
      writtenGrade: grade,
      rubric,
      stimulusIds: ['s1'],
      correctAnswerText: null,
    });

    const ungraded = computeStudentDrilldown(
      [written],
      response({ w: '<p>My <b>essay</b><script>x</script></p>' }),
      undefined,
      { rubricFor: () => undefined }
    );
    expect(ungraded.lines[0].answerHtml).toBe('<p>My <b>essay</b></p>');
    expect(ungraded.lines[0].rubric).toBeUndefined();
  });

  it('flags a recorded answer', () => {
    const spoken = q('s', 'free-response', '', {
      recording: { mode: 'audio' },
    } as unknown as Partial<QuizQuestion>);
    const r = response({}, {
      answers: [
        {
          questionId: 's',
          answer: '',
          answeredAt: 1,
          artifacts: [{ kind: 'audio', slot: 'primary' }],
        },
      ],
    } as unknown as Partial<QuizResponse>);
    expect(computeStudentDrilldown([spoken], r).lines[0].recorded).toBe(
      'audio'
    );
  });
});

describe('buildStudentReportHtml', () => {
  const drilldown = computeStudentDrilldown(
    [q('q1', 'MC', 'Paris', { text: 'Capital of <France>?' })],
    response({ q1: 'Rome' })
  );
  const job = {
    quizTitle: 'Capitals',
    studentName: 'Student 2',
    drilldown,
    targets: [{ label: 'T1 — Geography', percent: 0, band: 'beginning' }],
  };

  it('includes the correct answer, escaped text, score and targets', () => {
    const html = buildStudentReportHtml({
      ...job,
      includeCorrectAnswers: true,
    });
    expect(html).toContain('Capitals');
    expect(html).toContain('Student 2');
    expect(html).toContain('Score: 0% (0 of 1 points)');
    expect(html).toContain('Capital of &lt;France&gt;?');
    expect(html).toContain('Answer: Rome');
    expect(html).toContain('Correct answer: Paris');
    expect(html).toContain('<span class="num">Q1</span>');
    expect(html).toContain('T1 — Geography');
    expect(html).toContain('Beginning');
  });

  it('leaves the correct answers out when unchecked', () => {
    const html = buildStudentReportHtml({
      ...job,
      targets: [],
      includeCorrectAnswers: false,
    });
    expect(html).not.toContain('Correct answer');
    expect(html).not.toContain('Learning targets');
    expect(html).toContain('Answer: Rome');
  });
});

describe('computeStudentDrilldown numbering', () => {
  const questions = ['a', 'b', 'c', 'd', 'e'].map((id) => q(id, 'FIB', 'x'));
  const ids = (r: QuizResponse, opts = {}) =>
    computeStudentDrilldown(questions, r, undefined, opts).lines.map(
      (l) => `${l.number}:${l.questionId}`
    );

  it('numbers bank draws in the order the student got them', () => {
    const r = response({}, { servedQuestionIds: ['a', 'd', 'c'] });
    expect(ids(r, { drawOrder: true })).toEqual(['1:a', '2:d', '3:c']);
  });

  it('keeps a modification subset in quiz order, whatever order its ids were saved in', () => {
    const r = response({}, { servedQuestionIds: ['e', 'b'] });
    expect(ids(r)).toEqual(['1:b', '2:e']);
  });

  it('keeps quiz order and numbers for everyone else', () => {
    expect(ids(response({}))).toEqual(['1:a', '2:b', '3:c', '4:d', '5:e']);
  });
});

describe('computeStudentDrilldown modification levels', () => {
  const question = q('q1', 'MC', 'A', {
    modifiedText: 'Level 1 words',
    modifiedLevel2: { text: 'Level 2 words' },
  });
  const modified = {
    sessionMode: 'student',
    overridesByStudentUid: {
      s1: { modifiedQuestions: true, modificationLevel: 2 as const },
    },
  };
  const textFor = (extra: Partial<QuizResponse>, source = modified) =>
    computeStudentDrilldown(
      [question],
      response({ q1: 'A' }, extra),
      undefined,
      {
        modified: source,
      }
    ).lines[0].text;

  it('shows the wording of the level saved on the response', () => {
    expect(textFor({ modificationLevel: 1 })).toBe('Level 1 words');
    expect(textFor({})).toBe('Level 2 words');
    expect(textFor({ modificationLevel: 0 })).toBe('Question q1');
  });

  it('shows the class wording when the pace hides modified wording', () => {
    expect(
      textFor({ modificationLevel: 2 }, { ...modified, sessionMode: 'teacher' })
    ).toBe('Question q1');
  });
});
