import { describe, expect, it } from 'vitest';
import {
  miniAppEditResultsBlock,
  readGeneratedMiniAppResults,
  readMiniAppResultsRequest,
} from './miniAppGenerateResults';
import { buildMiniAppEditPrompt } from './miniAppEditPrompt';
import {
  MINI_APP_GENERATOR_RESULTS_PROMPT,
  MINI_APP_RESULTS_SPEC,
} from './miniAppSpec';

const HTML =
  '<button data-spart-submit>Submit</button><script>SpartBoard.submit({items:[]})</script>';

describe('readMiniAppResultsRequest', () => {
  it('reads true as a fresh graded draft and an object as edit context', () => {
    expect(readMiniAppResultsRequest(undefined)).toBeNull();
    expect(readMiniAppResultsRequest('yes')).toBeNull();
    expect(readMiniAppResultsRequest(true)).toEqual({
      manifest: null,
      answerKey: null,
      collectsResults: false,
    });
    expect(
      readMiniAppResultsRequest({ collectsResults: true, manifest: { a: 1 } })
    ).toEqual({ manifest: { a: 1 }, answerKey: null, collectsResults: true });
  });
});

describe('readGeneratedMiniAppResults', () => {
  it('keeps questions and key entries, dropping stray and malformed ones', () => {
    const out = readGeneratedMiniAppResults(
      {
        collects_results: true,
        manifest: {
          questions: [
            { id: 'q1', type: 'mc', prompt: 'Half?' },
            { id: 'q2', type: 'short', prompt: 'Word?' },
            { id: 'q3', type: 'other', prompt: 'Explain' },
            { id: 'q4', type: 'essay', prompt: 'Bad type' },
          ],
        },
        answer_key: {
          questions: {
            q1: { correct: '1/2' },
            q2: { correct: 'photosynthesis' },
            q3: { correct: 'anything' },
            q9: { correct: 'stray' },
          },
        },
      },
      HTML
    );
    expect(out.collectsResults).toBe(true);
    expect(out.manifest.questions.map((q) => q.id)).toEqual(['q1', 'q2', 'q3']);
    expect(out.answerKey.questions).toEqual({
      q1: { correct: '1/2' },
      q2: { accepted: ['photosynthesis'] },
    });
    expect(out.problems).toEqual([]);
  });

  it('reports an app that leaks its answers or never submits', () => {
    const out = readGeneratedMiniAppResults(
      {
        collects_results: true,
        manifest: { questions: [{ id: 'q1', type: 'mc', prompt: 'Half?' }] },
        answer_key: { questions: { q1: { correct: 'one half' } } },
      },
      "<script>const answer = 'one half'</script>"
    );
    expect(out.problems).toContain(
      'The app never sends results to SpartBoard.'
    );
    expect(out.problems).toContain(
      'The app shows the answer to q1 in its code.'
    );
  });

  it('merges short answers and drops keys the editor would split on commas', () => {
    const out = readGeneratedMiniAppResults(
      {
        collects_results: true,
        manifest: {
          questions: [
            { id: 'q1', type: 'short', prompt: 'a' },
            { id: 'q2', type: 'short', prompt: 'b' },
            { id: 'q3', type: 'multi', prompt: 'c' },
            { id: 'q4', type: 'order', prompt: 'd' },
          ],
        },
        answer_key: {
          questions: {
            q1: { correct: 'photosynthesis', accepted: ['photo synthesis'] },
            q2: { accepted: ['Washington, D.C.'] },
            q3: { correct: ['Paris, France', 'Rome'] },
            q4: { correct: ['a', 'b'] },
          },
        },
      },
      HTML
    );
    expect(out.answerKey.questions).toEqual({
      q1: { accepted: ['photo synthesis', 'photosynthesis'] },
      q4: { correct: ['a', 'b'] },
    });
  });

  it('keeps the current questions when an edit reply leaves them out', () => {
    const current = {
      collectsResults: true,
      manifest: { questions: [{ id: 'q1', type: 'mc', prompt: 'Half?' }] },
      answerKey: { questions: { q1: { correct: '1/2' } } },
    };
    const kept = readGeneratedMiniAppResults({ title: 't' }, HTML, current);
    expect(kept.collectsResults).toBe(true);
    expect(kept.manifest.questions.map((q) => q.id)).toEqual(['q1']);
    expect(kept.answerKey.questions).toEqual({ q1: { correct: '1/2' } });
    const off = readGeneratedMiniAppResults(
      { collects_results: false },
      HTML,
      current
    );
    expect(off.collectsResults).toBe(false);
  });

  it('returns no questions when the app does not collect results', () => {
    const out = readGeneratedMiniAppResults(
      { manifest: { questions: [{ id: 'q1', type: 'mc' }] } },
      '<p>timer</p>'
    );
    expect(out).toEqual({
      collectsResults: false,
      manifest: { questions: [] },
      answerKey: { questions: {} },
      problems: [],
    });
  });
});

describe('graded generator prompts', () => {
  it('shares the connector spec results protocol', () => {
    const protocol = MINI_APP_RESULTS_SPEC.slice(
      MINI_APP_RESULTS_SPEC.indexOf('## Does the app collect results?')
    );
    expect(MINI_APP_GENERATOR_RESULTS_PROMPT).toContain(protocol);
    expect(MINI_APP_GENERATOR_RESULTS_PROMPT).toContain('"answer_key"');
    expect(MINI_APP_GENERATOR_RESULTS_PROMPT).not.toContain('preview_script');
    expect(MINI_APP_GENERATOR_RESULTS_PROMPT).not.toContain(
      'SPART_MINIAPP_RESULT'
    );
  });

  it('sends the current questions with an edit and asks for them back', () => {
    const block = miniAppEditResultsBlock({
      collectsResults: true,
      manifest: { questions: [{ id: 'q1', type: 'mc', prompt: 'x' }] },
      answerKey: { questions: { q1: { correct: '</current_results>B' } } },
    });
    const { systemPrompt, userPrompt } = buildMiniAppEditPrompt(
      MINI_APP_GENERATOR_RESULTS_PROMPT,
      HTML,
      'add a question',
      block
    );
    expect(systemPrompt).toContain('"answer_key": ...');
    expect(userPrompt).toContain('"q1":{"correct":"<\\/current_results>B"}');
    expect(userPrompt.match(/<\/current_results>/g)).toHaveLength(1);
  });
});
