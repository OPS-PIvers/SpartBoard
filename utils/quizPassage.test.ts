import { describe, expect, it } from 'vitest';
import type { QuizPassage, QuizQuestion, QuizStimulus } from '@/types';
import { toPublicQuestion } from '@/hooks/quizSession/publicQuestion';
import {
  clampPassageRef,
  flattenPassage,
  passageExcerpt,
  passageFromText,
  passageRows,
  questionExcerpt,
  splitPastedParagraphs,
} from './quizPassage';
import { attachPaperTestStimuli } from './paperTestStimuli';
import { passageHtml } from './quizPassagePrint';
import {
  isEmptyTextStimulus,
  projectSessionStimuli,
  readAloudTextByStimulusId,
  sanitizeStimulusPointers,
} from './quizStimuli';
import { copyBankQuestions } from './questionBanks';

const passage: QuizPassage = {
  title: 'The **Pond**',
  byline: 'by A. Writer',
  blocks: [
    { id: 'a', kind: 'paragraph', text: 'One ++frog++ sat.' },
    { id: 'h', kind: 'heading', text: 'Winter' },
    { id: 'empty', kind: 'paragraph', text: '  ' },
    { id: 'i', kind: 'image', url: 'https://example.com/p.png' },
    { id: 'b', kind: 'paragraph', text: '*Two* frogs sat.' },
    { id: 'c', kind: 'paragraph', text: 'Three <frogs> sat.' },
  ],
};

const stimulus: QuizStimulus = {
  id: 's1',
  type: 'text',
  url: '',
  label: 'Text',
  text: flattenPassage(passage),
  passage,
};

const question: QuizQuestion = {
  id: 'q1',
  type: 'MC',
  text: 'Where?',
  correctAnswer: 'a',
  incorrectAnswers: ['b'],
  timeLimit: 0,
  stimulusIds: ['s1'],
  passageRef: { stimulusId: 's1', from: 2, to: 3 },
};

describe('quizPassage', () => {
  it('flattens to plain text without marks or images', () => {
    expect(flattenPassage(passage)).toBe(
      'The Pond\n\nby A. Writer\n\nOne frog sat.\n\nWinter\n\nTwo frogs sat.\n\nThree <frogs> sat.'
    );
  });

  it('numbers paragraphs only, skipping empty ones', () => {
    expect(passageRows(passage).map((r) => [r.block.id, r.number])).toEqual([
      ['a', 1],
      ['h', null],
      ['i', null],
      ['b', 2],
      ['c', 3],
    ]);
  });

  it('turns plain text into numbered paragraphs', () => {
    let n = 0;
    const made = passageFromText('First line.\n\n\nSecond.', () => `id${n++}`);
    expect(made.numbered).toBe(true);
    expect(made.blocks).toEqual([
      { id: 'id0', kind: 'paragraph', text: 'First line.' },
      { id: 'id1', kind: 'paragraph', text: 'Second.' },
    ]);
  });

  it('splits pasted text into paragraphs without breaking wrapped lines', () => {
    expect(splitPastedParagraphs('A wrapped\nline.\n\nNext.')).toEqual([
      'A wrapped line.',
      'Next.',
    ]);
    expect(splitPastedParagraphs('One.\nTwo.')).toEqual(['One.', 'Two.']);
    expect(splitPastedParagraphs('a wrapped\nline')).toEqual([
      'a wrapped\nline',
    ]);
  });

  it('excerpts a range and clamps one that no longer exists', () => {
    expect(
      passageExcerpt(passage, { from: 1, to: 2 }).map((r) => r.block.id)
    ).toEqual(['a', 'h', 'i', 'b']);
    expect(clampPassageRef(passage, { from: 5, to: 9 })).toEqual({
      from: 3,
      to: 3,
    });
    expect(clampPassageRef({ blocks: [] }, { from: 1, to: 1 })).toBeNull();
    expect(questionExcerpt(question.passageRef, [])).toBeNull();
  });

  it('keeps passage read-aloud off unless the passage turns it on', () => {
    const plain: QuizStimulus = { ...stimulus, id: 's2', passage: undefined };
    const quiz = {
      questions: [{ ...question, stimulusIds: ['s1', 's2'] }],
      stimuli: [stimulus, plain],
    };
    expect(Object.keys(readAloudTextByStimulusId(quiz))).toEqual(['s2']);
    expect(
      readAloudTextByStimulusId({
        ...quiz,
        stimuli: [{ ...stimulus, passage: { ...passage, readAloud: true } }],
      }).s1
    ).toContain('Two frogs sat.');
  });

  it('carries the passage and the ref to students', () => {
    expect(toPublicQuestion(question).passageRef).toEqual(question.passageRef);
    expect(
      projectSessionStimuli({ questions: [question], stimuli: [stimulus] })[0]
        ?.passage
    ).toEqual(passage);
  });

  it('remaps the ref when a bank question is copied', () => {
    let n = 0;
    const copy = copyBankQuestions(
      {
        id: 'bank',
        title: 'Bank',
        questions: [question],
        stimuli: [stimulus],
      },
      ['q1'],
      () => `new${n++}`
    );
    expect(copy.questions[0]?.passageRef?.stimulusId).toBe(copy.stimuli[0]?.id);
    expect(copy.stimuli[0]?.passage).toEqual(passage);
  });

  it('drops a ref whose passage was deleted', () => {
    const [clean] = sanitizeStimulusPointers([question], []);
    expect(clean?.passageRef).toBeUndefined();
  });

  it('does not treat a picture-only passage as empty', () => {
    expect(
      isEmptyTextStimulus({
        ...stimulus,
        text: '',
        passage: {
          blocks: [{ id: 'i', kind: 'image', url: 'https://example.com/p' }],
        },
      })
    ).toBe(false);
  });

  it('prints original paragraph numbers in the excerpt and escapes text', () => {
    const placed = attachPaperTestStimuli(
      [{ questionId: 'q1', row: 1 }],
      new Map([['q1', question]]),
      [stimulus],
      { images: {}, pages: {} }
    );
    const excerpt = placed.questions.get('q1')?.excerpt ?? '';
    expect(excerpt).toContain('>2</span>');
    expect(excerpt).toContain('>3</span>');
    expect(excerpt).not.toContain('>1</span>');
    expect(excerpt).toContain('Three &lt;frogs&gt; sat.');
    expect(passageHtml(passage)).toContain('<em>Two</em>');
  });
});
