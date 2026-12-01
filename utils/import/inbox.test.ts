import { describe, expect, it } from 'vitest';
import { parseImportInboxItem } from './inbox';

const stored = (over: Record<string, unknown> = {}) => ({
  url: 'https://edpuzzle.com/media/603babc9e9387642b1bc2659',
  title: 'Climate',
  platform: 'edpuzzle',
  selectionOnly: false,
  blocks: [{ type: 'paragraph', text: '1. Weather is...' }],
  images: [],
  receivedAt: 5,
  ...over,
});

describe('parseImportInboxItem', () => {
  it('keeps a stored video lesson', () => {
    const video = {
      youtubeId: 'WjqqUjDkh1c',
      start: 2,
      end: 90,
      stops: [
        {
          kind: 'choice',
          time: 10,
          text: 'Weather is...',
          choices: [{ text: 'daily', correct: true }, { text: 'yearly' }],
        },
        { kind: 'open', time: 20, text: 'Why?', image: 'https://a.b/c.png' },
        { kind: 'note', time: 30, text: 'Look', image: 'javascript:alert(1)' },
        { kind: 'choice', time: 40, text: 'Empty', choices: [] },
        { kind: 'audio', time: 50, text: 'x' },
      ],
    };
    expect(parseImportInboxItem('a', stored({ video }))?.video).toEqual({
      youtubeId: 'WjqqUjDkh1c',
      start: 2,
      end: 90,
      stops: [
        {
          kind: 'choice',
          time: 10,
          text: 'Weather is...',
          choices: [
            { text: 'daily', correct: true },
            { text: 'yearly', correct: false },
          ],
        },
        { kind: 'open', time: 20, text: 'Why?', image: 'https://a.b/c.png' },
        { kind: 'note', time: 30, text: 'Look' },
      ],
    });
  });

  it('keeps positive left-out counts', () => {
    const item = parseImportInboxItem(
      'a',
      stored({
        video: {
          youtubeId: 'WjqqUjDkh1c',
          stops: [],
          leftOut: { cut: 1, question: 0, other: 3, voiceover: 'x' },
        },
      })
    );
    expect(item?.video?.leftOut).toEqual({ cut: 1 });
  });

  it('leaves out a missing or malformed video', () => {
    expect(parseImportInboxItem('a', stored())).not.toHaveProperty('video');
    expect(
      parseImportInboxItem(
        'a',
        stored({ video: { youtubeId: 'bad', stops: [] } })
      )
    ).not.toHaveProperty('video');
  });

  it('keeps a stored card set and drops broken cards', () => {
    const cards = {
      cards: [
        { term: 'el perro', definition: 'the dog' },
        { term: 'sin definición' },
      ],
      termLanguage: 'es',
      definitionLanguage: 'not a tag!',
      leftOut: { picture: 2, audio: 0 },
    };
    expect(parseImportInboxItem('a', stored({ cards }))?.cards).toEqual({
      cards: [{ term: 'el perro', definition: 'the dog' }],
      termLanguage: 'es',
      leftOut: { picture: 2 },
    });
    expect(parseImportInboxItem('a', stored())).not.toHaveProperty('cards');
  });

  it('keeps a stored rubric and drops broken rows and levels', () => {
    const rubric = {
      criteria: [
        {
          name: 'Thesis',
          levels: [
            { label: 'Strong', points: 4, description: 'Clear' },
            { label: 'None', points: 'x' },
            { points: 2 },
          ],
        },
        { name: 'No levels' },
      ],
    };
    expect(parseImportInboxItem('a', stored({ rubric }))?.rubric).toEqual({
      criteria: [
        {
          name: 'Thesis',
          levels: [
            { label: 'Strong', points: 4, description: 'Clear' },
            { label: 'None', points: null },
          ],
        },
      ],
    });
    expect(parseImportInboxItem('a', stored())).not.toHaveProperty('rubric');
  });

  it('keeps a stored discussion prompt and drops an empty one', () => {
    expect(
      parseImportInboxItem('a', stored({ discussion: { prompt: 'Why?' } }))
        ?.discussion
    ).toEqual({ prompt: 'Why?' });
    expect(
      parseImportInboxItem('a', stored({ discussion: { prompt: ' ' } }))
    ).not.toHaveProperty('discussion');
  });
});
