import { createHash } from 'crypto';
import { describe, expect, it } from 'vitest';
import {
  leftAsIs,
  planDoc,
  runRename,
  spokenText,
} from './rename-app-in-help-center.mjs';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const step = {
  id: 's1',
  label: 'Open SpartBoard',
  text: 'SpartBoard opens.',
  narration: {
    source: 'generated',
    url: 'u',
    textHash: sha('Open SpartBoard. SpartBoard opens.'),
  },
  web: { locator: { name: 'Send to SpartBoard', pageTitle: 'SpartBoard' } },
  tour: { anchor: '', fallback: { role: 'button', name: 'SpartBoard' } },
};

describe('rename-app-in-help-center', () => {
  it('changes only words people read and keeps narration current', () => {
    const { update } = planDoc('building_guided_learning', {
      title: 'Set up SpartBoard',
      materials: [{ html: 'SpartBoard.submit({})' }],
      steps: [step, { id: 's2', text: 'Click **Menu**.' }],
    });
    const [first, second] = update.steps as (typeof step)[];
    expect(Object.keys(update).sort()).toEqual(['steps', 'title']);
    expect(update.title).toBe('Set up Spartboard');
    expect(first.text).toBe('Spartboard opens.');
    expect(first.web).toEqual(step.web);
    expect(first.tour).toEqual(step.tour);
    expect(first.narration.textHash).toBe(sha(spokenText(first)));
    expect(second).toEqual({ id: 's2', text: 'Click **Menu**.' });
  });

  it('leaves narration that was already out of date marked that way', () => {
    const { update } = planDoc('building_web_tours', {
      steps: [{ ...step, narration: { textHash: 'old' } }],
    });
    expect((update.steps as (typeof step)[])[0].narration.textHash).toBe('old');
  });

  it('edits a published copy inside its set and skips control docs', () => {
    expect(
      planDoc('building_guided_learning_tours', {
        set: { title: 'SpartBoard' },
      }).update
    ).toEqual({ 'set.title': 'Spartboard' });
    expect(planDoc('building_guided_learning_tours', {}).update).toEqual({});
  });

  it('lists the old name anywhere it does not change, such as a question', () => {
    const question = { text: 'What is SpartBoard?', choices: ['SpartBoard'] };
    expect(
      leftAsIs({ title: 'SpartBoard', steps: [{ ...step, question }] }).map(
        (left) => left.at
      )
    ).toEqual([
      'steps.0.tour.fallback.name',
      'steps.0.question.text',
      'steps.0.question.choices.0',
    ]);
  });

  it('writes nothing without apply, and guards each write with the read time', async () => {
    const writes: unknown[] = [];
    const doc = {
      id: 'a',
      updateTime: 7,
      data: () => ({ title: 'SpartBoard' }),
      ref: {
        update: (...args: unknown[]) => Promise.resolve(writes.push(args)),
      },
    };
    const db = {
      collection: (name: string) => ({
        get: () =>
          Promise.resolve({ docs: name === 'help_resources' ? [doc] : [] }),
      }),
    };
    await runRename(db, { log: () => undefined });
    expect(writes).toEqual([]);
    await runRename(db, { apply: true, log: () => undefined });
    expect(writes).toEqual([[{ title: 'Spartboard' }, { lastUpdateTime: 7 }]]);
  });
});
