import { describe, expect, it } from 'vitest';
import type { GuidedLearningSet } from '@/types';
import {
  buildTourContent,
  parsePublishedTour,
  tourPublishStatus,
} from './tourSnapshot';

const set = (over: Partial<GuidedLearningSet> = {}) =>
  ({
    id: 'set-1',
    title: 'Boards',
    mode: 'guided',
    imageUrls: ['https://i/1.png'],
    imagePaths: ['p/1.png'],
    steps: [
      {
        id: 's1',
        label: 'Open',
        xPct: 1,
        yPct: 1,
        imageIndex: 0,
        interactionType: 'tooltip',
        tour: { anchor: 'sidebar.boards', action: 'click' },
      },
    ],
    createdAt: 1,
    updatedAt: 2,
    ...over,
  }) as GuidedLearningSet;

const stored = (s: GuidedLearningSet, publishedAt = 5) =>
  parsePublishedTour(s.id, {
    set: Object.fromEntries(Object.entries(buildTourContent(s)).reverse()),
    publishedAt,
    publishedBy: 'admin',
  });

describe('tourPublishStatus', () => {
  it('is Draft until something is published', () => {
    expect(tourPublishStatus(set(), null)).toBe('draft');
  });

  it('is Published when only bookkeeping fields changed since', () => {
    const published = stored(set());
    expect(
      tourPublishStatus(
        set({ updatedAt: 99, description: 'x', imagePaths: ['q'] }),
        published
      )
    ).toBe('published');
  });

  it('never publishes the last editor, so an edit-then-undo stays Published', () => {
    const published = stored(set());
    const edited = set({
      updatedByUid: 'u9',
      updatedByName: 'Pat',
      updatedByAt: 99,
    });
    expect(tourPublishStatus(edited, published)).toBe('published');
    const content = buildTourContent(edited);
    expect(content).not.toHaveProperty('updatedByUid');
    expect(content).not.toHaveProperty('updatedByName');
    expect(content).not.toHaveProperty('updatedByAt');
  });

  it('stays Published when the set or the tour gains a district stamp', () => {
    const stamped = { ...set(), orgId: 'orono' } as GuidedLearningSet;
    expect(tourPublishStatus(stamped, stored(set()))).toBe('published');
    expect(buildTourContent(stamped)).not.toHaveProperty('orgId');
    const older = parsePublishedTour('set-1', {
      set: { ...buildTourContent(set()), orgId: 'orono' },
      publishedAt: 5,
    });
    expect(tourPublishStatus(set(), older)).toBe('published');
  });

  it('stays Published after a web tour check run, which is never published', () => {
    const published = stored(set());
    const checkedSet = set({
      webTourChecked: { by: 'u', at: 9, sig: 'x', results: { s1: 'found' } },
    });
    expect(tourPublishStatus(checkedSet, published)).toBe('published');
    expect(buildTourContent(checkedSet)).not.toHaveProperty('webTourChecked');
  });

  it('is Changes not published after a tour edit', () => {
    const published = stored(set());
    expect(tourPublishStatus(set({ watchPace: 'calm' }), published)).toBe(
      'changed'
    );
    expect(
      tourPublishStatus(set({ tourSetup: { widgets: ['clock'] } }), published)
    ).toBe('changed');
  });
});

describe('parsePublishedTour', () => {
  it('rejects docs without steps', () => {
    expect(parsePublishedTour('a', { set: {} })).toBeNull();
    expect(parsePublishedTour('a', null)).toBeNull();
  });

  it('pins the id to the doc id', () => {
    expect(stored(set({ id: 'other' }))?.set.id).toBe('other');
    expect(parsePublishedTour('doc-id', { set: { steps: [] } })?.set.id).toBe(
      'doc-id'
    );
  });
});

describe('buildTourContent', () => {
  it("never publishes a question's answers", () => {
    const lesson = set({
      steps: [
        {
          id: 'q1',
          xPct: 50,
          yPct: 50,
          imageIndex: 0,
          interactionType: 'question',
          question: {
            type: 'multiple-choice',
            text: 'Pick one',
            choices: ['A', 'B'],
            correctAnswer: 'A',
            matchingPairs: [{ left: 'l', right: 'r' }],
            sortingItems: ['x', 'y'],
          },
        },
      ],
    });
    expect(buildTourContent(lesson).steps[0].question).toEqual({
      type: 'multiple-choice',
      text: 'Pick one',
      choices: ['A', 'B'],
    });
  });
  it("never publishes a web step's check settings", () => {
    const web = set({
      surface: 'web',
      steps: [
        {
          id: 's1',
          xPct: 50,
          yPct: 50,
          imageIndex: 0,
          interactionType: 'tooltip',
          web: {
            urlPattern: 'https://a.example/*',
            action: 'type',
            locator: { role: 'textbox', name: 'Title' },
            noPress: false,
            checkValue: 'Test class',
            written: true,
          },
        },
      ],
    });
    const published = buildTourContent(web).steps[0].web;
    expect(published).not.toHaveProperty('noPress');
    expect(published).not.toHaveProperty('checkValue');
    expect(published).not.toHaveProperty('written');
    expect(published?.locator).toEqual({ role: 'textbox', name: 'Title' });
  });

  it("never publishes a web step's uncropped capture, but keeps its picture and markup", () => {
    const picture = {
      path: 'web_tour_pictures/t/a.jpg',
      w: 10,
      h: 10,
      markup: [{ id: 'n', kind: 'number' as const, x: 0.5, y: 0.5, n: 1 }],
    };
    const web = set({
      surface: 'web',
      steps: [
        {
          id: 's1',
          xPct: 50,
          yPct: 50,
          imageIndex: 0,
          interactionType: 'tooltip',
          web: {
            urlPattern: 'https://a.example/*',
            action: 'click',
            locator: {},
            picture: {
              ...picture,
              original: {
                path: 'web_tour_pictures/t/full.jpg',
                w: 20,
                h: 20,
                crop: { x: 0, y: 0, w: 0.5, h: 0.5 },
              },
            },
          },
        },
      ],
    });
    expect(buildTourContent(web).steps[0].web?.picture).toEqual(picture);
    expect(tourPublishStatus(web, stored(web))).toBe('published');
  });

  it("never publishes a web tour's goal, notes or Claude's questions", () => {
    const web = set({
      surface: 'web',
      webGoal: 'How to post a grade',
      steps: [
        {
          id: 's1',
          label: 'Open',
          xPct: 50,
          yPct: 50,
          imageIndex: 0,
          interactionType: 'tooltip',
          web: {
            urlPattern: 'https://a.example/*',
            action: 'click',
            locator: { role: 'button', name: 'Open' },
            note: 'opens the gradebook',
            claudeQuestion: 'Why open this?',
          },
        },
      ],
    });
    const out = buildTourContent(web);
    expect(out.webGoal).toBeUndefined();
    expect(out.steps[0].web).toEqual({
      urlPattern: 'https://a.example/*',
      action: 'click',
      locator: { role: 'button', name: 'Open' },
    });
    const published = stored(web);
    const edited = web.steps.map((s) =>
      s.web ? { ...s, web: { ...s.web, note: 'changed' } } : s
    );
    expect(
      tourPublishStatus({ ...web, webGoal: 'Other', steps: edited }, published)
    ).toBe('published');
  });
});
