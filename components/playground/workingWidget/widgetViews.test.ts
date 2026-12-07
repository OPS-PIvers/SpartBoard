import { describe, expect, it } from 'vitest';
import { SCENE_KEYS } from '@/components/dev/playgroundScenes';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { liveDataFor } from '@/components/dev/playgroundLiveData';
import {
  LIVE_FLOW_WIDGETS,
  WIDGET_VIEWS,
  findWidgetView,
  pickableViews,
} from './widgetViews';

describe('Playground widget views', () => {
  it('gives every listed view a sample scene, and every scene a listed view', () => {
    const listed = Object.entries(WIDGET_VIEWS).flatMap(([type, views]) =>
      (views ?? []).map((v) => `${type}:${v.id}`)
    );
    expect([...SCENE_KEYS].sort()).toEqual([...listed].sort());
  });

  it('lists each view once per widget, on a real widget type', () => {
    for (const [type, views] of Object.entries(WIDGET_VIEWS)) {
      expect(Object.hasOwn(WIDGET_DEFAULTS, type)).toBe(true);
      const ids = (views ?? []).map((v) => v.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('treats the widget itself and unknown ids as no view', () => {
    expect(findWidgetView('quiz', 'widget')).toBeNull();
    expect(findWidgetView('quiz', 'nope')).toBeNull();
    expect(findWidgetView('quiz', '../x')).toBeNull();
    expect(findWidgetView('quiz', 'results')?.label).toBe('Results');
  });

  it('gives every live-flow widget sample data and lists only its student screens', () => {
    for (const type of LIVE_FLOW_WIDGETS) {
      expect(liveDataFor(type)).not.toBeNull();
      expect(
        pickableViews(type).every((v) => v.inList ?? v.surface === 'page')
      ).toBe(true);
    }
    // A Frame already on a teacher view keeps it in its list.
    expect(pickableViews('quiz', 'monitor').map((v) => v.id)).toContain(
      'monitor'
    );
    expect(pickableViews('writing')).toEqual(WIDGET_VIEWS.writing);
  });

  it('opens every sample quiz from Drive and gives each assignment a class at work', () => {
    const data = liveDataFor('quiz');
    if (!data) throw new Error('no quiz data');
    const metas = Object.entries(data.firestoreDocs).filter(([path]) =>
      /\/quizzes\/[^/]+$/.test(path)
    );
    expect(metas.length).toBeGreaterThan(0);
    for (const [, meta] of metas)
      expect(data.driveFiles[String(meta.driveFileId)]).toBeDefined();
    const sessions = Object.keys(data.firestoreDocs).filter((path) =>
      /^quiz_sessions\/[^/]+$/.test(path)
    );
    expect(sessions.length).toBe(4);
    for (const path of sessions) {
      const answers = Object.keys(data.firestoreDocs).filter((p) =>
        p.startsWith(`${path}/responses/`)
      );
      expect(answers.length).toBeGreaterThan(5);
    }
  });
  it('gives every sample Mini App assignment its session and its class work', () => {
    const data = liveDataFor('miniApp');
    if (!data) throw new Error('no Mini Apps data');
    const assignments = Object.entries(data.firestoreDocs).filter(([path]) =>
      /\/miniapp_assignments\/[^/]+$/.test(path)
    );
    expect(assignments.length).toBeGreaterThan(1);
    for (const [, a] of assignments) {
      const session =
        data.firestoreDocs[`mini_app_sessions/${String(a.sessionId)}`];
      expect(session).toBeDefined();
      const work = Object.keys(data.firestoreDocs).filter((p) =>
        p.startsWith(`mini_app_sessions/${String(a.sessionId)}/submissions/`)
      );
      expect(work.length).toBeGreaterThan(5);
    }
    // Monitor and Results sit behind admin previews.
    expect(data.features).toContain('mini-app-results');
    expect(data.config).toEqual({ activeApp: null });
  });

  it('opens every sample video activity from Drive and gives each assignment its key and a class at work', () => {
    const data = liveDataFor('video-activity');
    if (!data) throw new Error('no video activity data');
    const metas = Object.entries(data.firestoreDocs).filter(([path]) =>
      /\/video_activities\/[^/]+$/.test(path)
    );
    expect(metas.length).toBe(6);
    for (const [, meta] of metas)
      expect(data.driveFiles[String(meta.driveFileId)]).toBeDefined();
    const sessions = Object.keys(data.firestoreDocs).filter((path) =>
      /^video_activity_sessions\/[^/]+$/.test(path)
    );
    expect(sessions.length).toBe(3);
    for (const path of sessions) {
      expect(data.firestoreDocs[`${path}/key/answers`]).toBeDefined();
      const answers = Object.keys(data.firestoreDocs).filter((p) =>
        p.startsWith(`${path}/responses/`)
      );
      expect(answers.length).toBeGreaterThan(5);
    }
  });

  it('opens every sample Guided Learning set and gives each assignment a class at work', () => {
    const data = liveDataFor('guided-learning');
    if (!data) throw new Error('no Guided Learning data');
    const sets = Object.entries(data.firestoreDocs).filter(([path]) =>
      /\/guided_learning\/[^/]+$/.test(path)
    );
    expect(sets.length).toBe(6);
    for (const [, meta] of sets) {
      const body = data.driveFiles[String(meta.driveFileId)] as {
        steps: unknown[];
      };
      expect(body.steps.length).toBe(meta.stepCount);
    }
    const assignments = Object.keys(data.firestoreDocs).filter((path) =>
      /\/guided_learning_assignments\/[^/]+$/.test(path)
    );
    expect(assignments.length).toBe(3);
    for (const path of assignments) {
      const id = path.split('/').pop();
      const answers = Object.keys(data.firestoreDocs).filter((p) =>
        p.startsWith(`guided_learning_sessions/${id}/responses/`)
      );
      expect(answers.length).toBeGreaterThan(5);
    }
    expect(pickableViews('guided-learning').map((v) => v.id)).toEqual([
      'create',
      'record',
      'shared',
      'student',
      'question',
    ]);
  });
});
