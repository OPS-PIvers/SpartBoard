import { describe, expect, it } from 'vitest';
import { videoView } from './apps';
import {
  toStoredVideoQuestion,
  type VideoContent,
  type VideoFriendlyQuestion,
  type VideoQuestion,
} from './videoStore';

const stored = (id: string, input: Omit<VideoFriendlyQuestion, 'id'>) =>
  toStoredVideoQuestion({ ...input, id }, 1, undefined, () => id);

const mc = (id: string, extra: Partial<VideoFriendlyQuestion> = {}) =>
  stored(id, {
    type: 'multiple_choice',
    text: `Question ${id}`,
    timestamp_seconds: 10,
    correct_answer: 'right',
    incorrect_answers: ['wrong'],
    ...extra,
  });

const activity = (questions: VideoQuestion[]): VideoContent => ({
  id: 'v1',
  title: 'Water cycle',
  youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
  questions,
  createdAt: 1,
  updatedAt: 2,
});

describe('videoView', () => {
  it('numbers questions from 1 and carries their times', () => {
    const view = videoView(
      'v1',
      activity([
        mc('a', { timestamp_seconds: 42 }),
        stored('b', {
          type: 'short_answer',
          text: 'Why?',
          timestamp_seconds: 3725,
          points: 3,
        }),
      ]),
      {}
    );
    expect(view).toMatchObject({
      view: 'video',
      activity_id: 'v1',
      title: 'Water cycle',
      youtube_url: 'https://www.youtube.com/watch?v=abcdefghijk',
      shared_with_plc: false,
      updated_at: 2,
    });
    expect(view.questions).toMatchObject([
      {
        n: 1,
        id: 'a',
        type: 'multiple_choice',
        timestamp_seconds: 42,
        correct_answer: 'right',
        incorrect_answers: ['wrong'],
        points: 1,
        changed: false,
      },
      {
        n: 2,
        id: 'b',
        type: 'short_answer',
        timestamp_seconds: 3725,
        points: 3,
        changed: false,
      },
    ]);
  });

  it('marks new, retimed and rekeyed questions, not untouched ones', () => {
    const previous = activity([mc('same'), mc('time'), mc('key')]);
    const next = activity([
      mc('same'),
      mc('time', { timestamp_seconds: 20 }),
      mc('key', { correct_answer: 'new right' }),
      mc('new'),
    ]);
    const changed = Object.fromEntries(
      videoView('v1', next, {}, previous).questions.map(
        (q): [string, boolean] => [String(q.id), q.changed]
      )
    );
    expect(changed).toEqual({ same: false, time: true, key: true, new: true });
  });

  it('follows meta.sync for shared_with_plc', () => {
    expect(
      videoView('v1', activity([]), { sync: { groupId: 'g' } }).shared_with_plc
    ).toBe(true);
    expect(videoView('v1', activity([]), {}).shared_with_plc).toBe(false);
  });
});
