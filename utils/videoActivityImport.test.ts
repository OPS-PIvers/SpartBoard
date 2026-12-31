import { describe, expect, it } from 'vitest';
import { leftOutSummary, videoContentFromLesson } from './videoActivityImport';
import type { ImportVideoLesson } from '@/functions/src/shared/import/contract';

const choice = (text: string, correct = false) => ({ text, correct });

const LESSON: ImportVideoLesson = {
  youtubeId: 'WjqqUjDkh1c',
  start: 12,
  end: 140,
  stops: [
    { kind: 'note', time: 20, text: 'Look here' },
    {
      kind: 'choice',
      time: 30,
      text: 'Weather is...',
      choices: [choice('yearly'), choice('daily', true), choice('never')],
    },
    {
      kind: 'choice',
      time: 40,
      text: 'Pick both',
      choices: [choice('a', true), choice('b', true), choice('c')],
    },
    {
      kind: 'choice',
      time: 50,
      text: 'No key',
      choices: [choice('x'), choice('y')],
    },
    { kind: 'open', time: 60, text: 'Why?' },
  ],
};

describe('videoContentFromLesson', () => {
  it('maps every stop kind and keeps the options in their order', () => {
    const out = videoContentFromLesson(LESSON);
    expect(out.youtubeUrl).toBe('https://www.youtube.com/watch?v=WjqqUjDkh1c');
    expect(out.clip).toEqual({ start: 12, end: 140 });
    expect(out.notes.map(({ timestamp, text }) => [timestamp, text])).toEqual([
      [20, 'Look here'],
    ]);
    const [mc, ma, keyless, sa] = out.questions;
    expect(mc).toMatchObject({
      type: 'MC',
      timestamp: 30,
      correctAnswer: 'daily',
      incorrectAnswers: ['yearly', 'never'],
      optionOrder: [1, 0, 2],
    });
    expect(mc).not.toHaveProperty('needsKey');
    expect(ma).toMatchObject({
      type: 'MA',
      correctAnswer: 'a|b',
      incorrectAnswers: ['c'],
    });
    expect(ma).not.toHaveProperty('optionOrder');
    expect(keyless).toMatchObject({
      type: 'MC',
      correctAnswer: '',
      incorrectAnswers: ['x', 'y'],
      needsKey: true,
    });
    expect(sa).toMatchObject({ type: 'SA', correctAnswer: '', timestamp: 60 });
  });

  it('drops wrong options past the editor cap but never a right one', () => {
    const many = Array.from({ length: 8 }, (_, i) => choice(`w${i}`));
    const out = videoContentFromLesson({
      youtubeId: 'WjqqUjDkh1c',
      stops: [
        {
          kind: 'choice',
          time: 5,
          text: 'Lots',
          choices: [...many, choice('right', true)],
        },
      ],
    });
    expect(out.questions[0].correctAnswer).toBe('right');
    expect(out.questions[0].incorrectAnswers).toEqual(['w0', 'w1', 'w2', 'w3']);
  });
});

describe('videoContentFromLesson pictures', () => {
  it('points a stop at its copied picture and drops one that was not copied', () => {
    const out = videoContentFromLesson(
      {
        youtubeId: 'WjqqUjDkh1c',
        stops: [
          {
            kind: 'open',
            time: 1,
            text: 'A',
            image: 'https://a.example/1.png',
          },
          {
            kind: 'note',
            time: 2,
            text: 'B',
            image: 'https://a.example/1.png',
          },
          {
            kind: 'open',
            time: 3,
            text: 'C',
            image: 'https://a.example/x.png',
          },
        ],
      },
      {
        pictures: new Map([['https://a.example/1.png', 'drive-file-1']]),
      }
    );
    expect(out.questions[0].imageDriveFileId).toBe('drive-file-1');
    expect(out.notes[0].imageDriveFileId).toBe('drive-file-1');
    expect(out.questions[1]).not.toHaveProperty('imageDriveFileId');
  });
});

describe('leftOutSummary', () => {
  it('lists what was left out in one sentence', () => {
    expect(leftOutSummary({})).toBe(null);
    expect(leftOutSummary({ voiceover: 1 })).toBe(
      'Skipped: voiceover narration.'
    );
    expect(leftOutSummary({ cut: 1, question: 2, feedback: 3 })).toBe(
      'Skipped: 2 questions SpartBoard has no kind for, answer feedback and 1 cut in the middle of the video (students see that part).'
    );
  });

  it('states the question and note limit before the rest', () => {
    expect(leftOutSummary({ overLimit: 5 })).toBe(
      '200 question and note limit reached. 5 were skipped.'
    );
    expect(leftOutSummary({ overLimit: 1, voiceover: 1 })).toBe(
      '200 question and note limit reached. 1 was skipped. Skipped: voiceover narration.'
    );
  });

  it('passes on what the reader left out', () => {
    const out = videoContentFromLesson({
      youtubeId: 'WjqqUjDkh1c',
      start: 5,
      stops: [
        { kind: 'open', time: 10, text: 'Why?' },
        { kind: 'note', time: 20, text: 'Look' },
      ],
      leftOut: { voiceover: 1 },
    });
    expect(out.leftOut).toBe('Skipped: voiceover narration.');
    expect(videoContentFromLesson(LESSON).leftOut).toBe(null);
  });
  it('counts answer choices past what a keyless question can hold', () => {
    const out = videoContentFromLesson({
      youtubeId: 'WjqqUjDkh1c',
      stops: [
        {
          kind: 'choice',
          time: 10,
          text: 'Pick',
          choices: Array.from({ length: 7 }, (_, i) => ({
            text: `c${i}`,
            correct: false,
          })),
        },
      ],
    });
    expect(out.leftOut).toBe(
      'Skipped: 2 answer choices past the most a question can hold.'
    );
  });
});
