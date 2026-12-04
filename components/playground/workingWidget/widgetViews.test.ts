import { describe, expect, it } from 'vitest';
import { SCENE_KEYS } from '@/components/dev/playgroundScenes';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { WIDGET_VIEWS, findWidgetView } from './widgetViews';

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
});
