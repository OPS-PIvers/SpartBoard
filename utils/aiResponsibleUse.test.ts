import { describe, it, expect } from 'vitest';
import {
  clampAiRotateSec,
  nextAiQuestionId,
  withCustomAiContent,
  findAiLevel,
  flattenAiQuestions,
  parseBoldSpans,
  pickRandomQuestionId,
  resolveAiContent,
} from './aiResponsibleUse';
import {
  AI_POLICY_LINE,
  AI_SCALE_PRESETS,
  DEFAULT_AI_QUESTION_PHASES,
  DEFAULT_AI_TASK_GROUPS,
  DEFAULT_AI_TERMS,
} from '@/config/aiResponsibleUseContent';

describe('resolveAiContent', () => {
  it('defaults to the OPS 4-level scale with the district lists', () => {
    const r = resolveAiContent(undefined);
    expect(r.preset).toBe('ops-4');
    expect(r.levels.map((l) => l.id)).toEqual([
      'free',
      'assisted',
      'enhanced',
      'empowered',
    ]);
    expect(r.showPolicyLine).toBe(false);
    expect(r.terms).toBe(DEFAULT_AI_TERMS);
    expect(r.questionPhases).toBe(DEFAULT_AI_QUESTION_PHASES);
    expect(r.taskGroups).toBe(DEFAULT_AI_TASK_GROUPS);
  });

  it('uses the OMS Three Pillars scale when a building picks it', () => {
    const r = resolveAiContent({ preset: 'oms-3' });
    expect(r.levels.map((l) => l.id)).toEqual(['free', 'assisted', 'enhanced']);
    expect(r.levels[0].iCan).toHaveLength(5);
  });

  it('falls back to OPS for an unknown stored preset', () => {
    const r = resolveAiContent({ preset: 'nope' as never });
    expect(r.preset).toBe('ops-4');
  });

  it('applies level overrides without touching the id or other levels', () => {
    const r = resolveAiContent({
      levelOverrides: {
        free: { title: 'No AI', id: 'empowered' } as never,
        assisted: { subtitle: undefined },
      },
    });
    expect(r.levels[0]).toMatchObject({ id: 'free', title: 'No AI' });
    expect(r.levels[1].subtitle).toBe(
      'Student uses AI for tasks unrelated to assessed skill'
    );
    expect(r.levels[2]).toBe(AI_SCALE_PRESETS['ops-4'].levels[2]);
  });

  it('replaces lists only when the building list is non-empty', () => {
    const terms = [{ id: 'x', term: 'X', definition: 'Y' }];
    expect(resolveAiContent({ terms }).terms).toBe(terms);
    expect(resolveAiContent({ terms: [] }).terms).toBe(DEFAULT_AI_TERMS);
    expect(resolveAiContent({ questionPhases: [] }).questionPhases).toBe(
      DEFAULT_AI_QUESTION_PHASES
    );
  });

  it('turns the policy line on only when the admin enables it', () => {
    expect(resolveAiContent({ showPolicyLine: true }).showPolicyLine).toBe(
      true
    );
  });
});

describe('findAiLevel', () => {
  it('returns null for a stored Empowered level on an OMS building', () => {
    const { levels } = resolveAiContent({ preset: 'oms-3' });
    expect(findAiLevel(levels, 'empowered')).toBeNull();
    expect(findAiLevel(levels, null)).toBeNull();
    expect(findAiLevel(levels, 'free')?.title).toBe('AI Free');
  });
});

describe('questions', () => {
  it('flattens by phase and filters to one phase', () => {
    expect(flattenAiQuestions(DEFAULT_AI_QUESTION_PHASES)).toHaveLength(15);
    const one = flattenAiQuestions(DEFAULT_AI_QUESTION_PHASES, 'ownership');
    expect(one.map((q) => q.id)).toEqual([
      'ownership-1',
      'ownership-2',
      'ownership-3',
    ]);
    expect(one[0].phase.id).toBe('ownership');
  });

  it('picks a different random question when there is a choice', () => {
    const qs = flattenAiQuestions(DEFAULT_AI_QUESTION_PHASES, 'intent');
    expect(pickRandomQuestionId(qs, 'intent-1', () => 0)).toBe('intent-2');
    expect(pickRandomQuestionId(qs.slice(0, 1), 'intent-1', () => 0)).toBe(
      'intent-1'
    );
    expect(pickRandomQuestionId([], null)).toBeNull();
  });
});

describe('parseBoldSpans', () => {
  it('splits bold spans from plain text', () => {
    expect(parseBoldSpans('We value **a** and **b**.')).toEqual([
      { text: 'We value ', bold: false },
      { text: 'a', bold: true },
      { text: ' and ', bold: false },
      { text: 'b', bold: true },
      { text: '.', bold: false },
    ]);
  });
});

describe('district content', () => {
  it('keeps the verbatim district text', () => {
    expect({
      policy: AI_POLICY_LINE,
      presets: AI_SCALE_PRESETS,
      tasks: DEFAULT_AI_TASK_GROUPS,
      terms: DEFAULT_AI_TERMS,
      questions: DEFAULT_AI_QUESTION_PHASES,
    }).toMatchSnapshot();
  });

  it('has unique ids across terms, questions and tasks', () => {
    const ids = [
      ...DEFAULT_AI_TERMS.map((t) => t.id),
      ...flattenAiQuestions(DEFAULT_AI_QUESTION_PHASES).map((q) => q.id),
      ...DEFAULT_AI_TASK_GROUPS.flatMap((g) => g.tasks.map((t) => t.id)),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('custom board content', () => {
  const base = resolveAiContent(undefined);

  it('files a question with an unknown phase under the first phase', () => {
    const merged = withCustomAiContent(
      base,
      [],
      [{ id: 'mine', phaseId: 'gone', text: 'Why?' }]
    );
    expect(merged.questionPhases[0].questions.at(-1)?.id).toBe('mine');
  });

  it('wraps to the first question and holds a safe interval', () => {
    const all = flattenAiQuestions(base.questionPhases);
    expect(nextAiQuestionId(all, all.at(-1)?.id)).toBe(all[0].id);
    expect(nextAiQuestionId([], null)).toBeNull();
    expect(clampAiRotateSec(1)).toBe(30);
    expect(clampAiRotateSec(undefined)).toBe(60);
  });
});
