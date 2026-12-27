import { describe, expect, it, vi } from 'vitest';
import {
  edpuzzleLessonId,
  firstImage,
  htmlText,
  lessonBlocks,
  lessonFromEdpuzzle,
  readEdpuzzleLesson,
} from './lesson';
import youtubeLesson from './fixtures/youtubeLesson.json';
import trimmedLesson from './fixtures/trimmedLesson.json';

const ID = '603babc9e9387642b1bc2659';

const html = (s: string) => [{ text: '', html: s }];
const lesson = (over: Record<string, unknown> = {}) => ({
  title: 'Climate',
  source: 'youtube',
  videoId: 'WjqqUjDkh1c',
  originalVideoDuration: 200,
  sections: [{ time: 0, duration: 200 }],
  questions: [],
  notes: [],
  ...over,
});

describe('edpuzzleLessonId', () => {
  it.each([
    [`https://edpuzzle.com/media/${ID}`, ID],
    [`https://edpuzzle.com/media/${ID}/edit?x=1`, ID],
    [`https://www.edpuzzle.com/media/${ID}`, ID],
    ['https://edpuzzle.com/media/abc', null],
    [`https://edpuzzle.com/assignments/${ID}/watch`, null],
    [`https://evil.example/media/${ID}`, null],
    ['not a url', null],
  ])('%s', (href, id) => {
    expect(edpuzzleLessonId(href)).toBe(id);
  });
});

describe('htmlText', () => {
  it('keeps line breaks, decodes entities and runs nothing', () => {
    expect(
      htmlText(
        '<p>&icirc;n acelaşi&nbsp;timp</p><p>a &amp; b<br>c</p><img src=x onerror=alert(1)>'
      )
    ).toBe('în acelaşi timp\na & b\nc');
  });
});

describe('firstImage', () => {
  it('takes the first https picture and decodes its address', () => {
    expect(
      firstImage(
        html(
          '<p>Look</p><img src="/rel.png"><img alt="x" src="https://img.example/a.png?w=1&amp;h=2"><img src="https://img.example/b.png">'
        )
      )
    ).toBe('https://img.example/a.png?w=1&h=2');
  });

  it('leaves out pages with no https picture', () => {
    expect(firstImage(html('<img src="http://img.example/a.png">'))).toBe(
      undefined
    );
    expect(firstImage(html('<p>none</p>'))).toBe(undefined);
  });
});

describe('lessonFromEdpuzzle', () => {
  it('reads the real YouTube lesson', () => {
    const read = lessonFromEdpuzzle(youtubeLesson);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.title).toBe('YouTube video');
    expect(read.video.youtubeId).toBe('WjqqUjDkh1c');
    expect(read.video).not.toHaveProperty('start');
    expect(read.video).not.toHaveProperty('end');
    expect(read.video.stops.map((s) => [s.kind, s.time])).toEqual([
      ['choice', 43.19],
      ['choice', 48.68],
      ['choice', 73.46],
      ['choice', 104.04],
    ]);
    const first = read.video.stops[0];
    expect(first.text).toBe('Cele patru operaţii se efectuează');
    expect(first.kind === 'choice' && first.choices[0]).toEqual({
      text: 'în acelaşi timp',
      correct: false,
    });
  });

  it('reads a real trimmed lesson with question times on the whole video', () => {
    const read = lessonFromEdpuzzle(trimmedLesson);
    expect(read.ok && read.video).toMatchObject({
      start: 3.87,
      end: 159.58,
    });
    expect(read.ok && read.video.stops.at(-1)?.time).toBe(159.58);
  });

  it('counts what it leaves out', () => {
    const read = lessonFromEdpuzzle(
      lesson({
        sections: [
          { time: 0, duration: 40 },
          { time: 60, duration: 40 },
          { time: 100, duration: 100 },
        ],
        voiceovers: [{ time: 3 }],
        questions: [
          {
            type: 'multiple-choice',
            time: 30,
            body: html('<p>Q</p>'),
            feedback: [{ html: '', audio: {} }],
            choices: [
              {
                body: html('<p>a</p><img src="https://img.example/c.png">'),
                isCorrect: true,
                feedback: [{ html: '<p>Nice</p>' }],
              },
            ],
          },
          { type: 'audio', time: 50, body: html('<p>Say it</p>') },
        ],
      })
    );
    expect(read.ok && read.video.leftOut).toEqual({
      question: 1,
      voiceover: 1,
      feedback: 1,
      choicePicture: 1,
      cut: 1,
    });
  });

  it('counts the questions and notes past the limit', () => {
    const read = lessonFromEdpuzzle(
      lesson({
        notes: Array.from({ length: 205 }, (_, i) => ({
          time: i,
          body: html(`<p>Note ${i}</p>`),
        })),
      })
    );
    expect(read.ok && read.video.stops).toHaveLength(200);
    expect(read.ok && read.video.leftOut).toEqual({ overLimit: 5 });
  });

  it('refuses a video Edpuzzle hosts itself', () => {
    expect(
      lessonFromEdpuzzle(
        lesson({ source: 'edpuzzle', videoId: 'a'.repeat(24) })
      )
    ).toEqual({ ok: false, why: 'not-youtube' });
  });

  it('turns the kept sections into a clip', () => {
    const read = lessonFromEdpuzzle(
      lesson({
        sections: [
          { time: 12, duration: 30 },
          { time: 42, duration: 100.5 },
        ],
      })
    );
    expect(read.ok && read.video).toMatchObject({ start: 12, end: 142.5 });
  });

  it('maps questions and notes in time order and counts what it skipped', () => {
    const read = lessonFromEdpuzzle(
      lesson({
        questions: [
          {
            type: 'multiple-choice',
            time: 30,
            body: html('<p>Weather is...</p>'),
            choices: [
              { body: html('<p>daily</p>'), isCorrect: true },
              { body: html('<p>yearly</p>'), isCorrect: false },
              { body: html('<p> </p>'), isCorrect: false },
            ],
          },
          {
            type: 'open-ended',
            time: 90,
            body: html('<p>Why?</p><img src="https://img.example/q.png">'),
          },
          { type: 'audio', time: 50, body: html('<p>Say it</p>') },
        ],
        notes: [{ time: 10, body: html('<p>Look here</p>') }],
      })
    );
    expect(read).toEqual({
      ok: true,
      title: 'Climate',
      skipped: 1,
      video: {
        youtubeId: 'WjqqUjDkh1c',
        leftOut: { question: 1 },
        stops: [
          { kind: 'note', time: 10, text: 'Look here' },
          {
            kind: 'choice',
            time: 30,
            text: 'Weather is...',
            choices: [
              { text: 'daily', correct: true },
              { text: 'yearly', correct: false },
            ],
          },
          {
            kind: 'open',
            time: 90,
            text: 'Why?',
            image: 'https://img.example/q.png',
          },
        ],
      },
    });
  });
});

describe('lessonBlocks', () => {
  it('writes the lesson as numbered questions with their options', () => {
    expect(
      lessonBlocks('Climate', {
        youtubeId: 'WjqqUjDkh1c',
        stops: [
          { kind: 'note', time: 65, text: 'Look' },
          {
            kind: 'choice',
            time: 70,
            text: 'Pick',
            choices: [{ text: 'A', correct: false }],
          },
          { kind: 'open', time: 80, text: 'Why?' },
        ],
      })
    ).toEqual([
      { type: 'heading', level: 1, text: 'Climate' },
      { type: 'quote', text: '1:05 Look' },
      { type: 'paragraph', text: '1. Pick' },
      { type: 'listItem', text: 'A' },
      { type: 'paragraph', text: '2. Why?' },
    ]);
  });
});

describe('readEdpuzzleLesson', () => {
  it('reads the lesson from Edpuzzle with its id', async () => {
    let asked = '';
    const read = await readEdpuzzleLesson(ID, (url) => {
      asked = url;
      return Promise.resolve(youtubeLesson);
    });
    expect(asked).toBe(`https://edpuzzle.com/api/v3/media/${ID}`);
    expect(read.ok && read.blocks[0]).toEqual({
      type: 'heading',
      level: 1,
      text: 'YouTube video',
    });
  });

  it('reports a failed read so Send can fall back', async () => {
    expect(
      await readEdpuzzleLesson(ID, () => Promise.reject(new Error('403')))
    ).toEqual({ ok: false, why: 'unreadable', reason: '403' });
  });

  it('sends a video-only lesson as a watch-only activity', async () => {
    const read = await readEdpuzzleLesson(ID, () => Promise.resolve(lesson()));
    expect(read.ok && read.video).toEqual({
      youtubeId: 'WjqqUjDkh1c',
      stops: [],
    });
  });
});

describe('htmlText without a DOM parser', () => {
  it('survives out-of-range numeric entities and prototype names', () => {
    vi.stubGlobal(
      'DOMParser',
      class {
        parseFromString(): never {
          throw new TypeError('Trusted Types');
        }
      }
    );
    try {
      expect(htmlText('<p>a &#1114112; b &#x110000; &constructor; c</p>')).toBe(
        'a b &constructor; c'
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
