import React from 'react';
import { describe, it, expect } from 'vitest';
import {
  getTitle,
  getDefaultWidgetConfig,
  isWidgetLayout,
  createBoardSnapshot,
} from './widgetHelpers';
import {
  WidgetData,
  TimeToolConfig,
  WidgetType,
  ChecklistConfig,
  FeaturePermission,
  WidgetLayout,
  WidgetOutput,
} from '@/types';
import { RETIRED_TOOLS, TOOLS } from '@/config/tools';

describe('widgetHelpers', () => {
  describe('isWidgetLayout', () => {
    it('returns true for a valid WidgetLayout object', () => {
      const layout: WidgetLayout = { content: 'test content' };
      expect(isWidgetLayout(layout)).toBe(true);
    });

    it('returns true for a valid layout object with header', () => {
      const output: WidgetOutput = {
        content: 'hello',
        header: 'header',
      };
      expect(isWidgetLayout(output)).toBe(true);
    });

    it('returns false for React elements', () => {
      const element = React.createElement('div', null, 'hello');
      expect(isWidgetLayout(element)).toBe(false);
    });

    it('returns false for null/undefined/string', () => {
      expect(isWidgetLayout(null)).toBe(false);
      expect(isWidgetLayout('string')).toBe(false);
    });

    it('returns false for an object without content property', () => {
      const obj = { someOtherProp: 'test' };
      expect(isWidgetLayout(obj as unknown as WidgetOutput)).toBe(false);
    });
  });

  describe('getTitle', () => {
    it('returns custom title if present', () => {
      const widget = {
        customTitle: 'My Title',
        type: 'time-tool',
      } as WidgetData;
      expect(getTitle(widget)).toBe('My Title');
    });

    it('returns admin displayName if present and no customTitle', () => {
      const widget = { type: 'calendar' } as WidgetData;
      const permission = {
        displayName: 'District Calendar',
      } as FeaturePermission;
      expect(getTitle(widget, permission)).toBe('District Calendar');
    });

    it('prioritizes customTitle over admin displayName', () => {
      const widget = {
        type: 'calendar',
        customTitle: 'Teacher Title',
      } as WidgetData;
      const permission = {
        displayName: 'District Calendar',
      } as FeaturePermission;
      expect(getTitle(widget, permission)).toBe('Teacher Title');
    });

    it('trims the admin name and skips a blank one', () => {
      const widget = { type: 'lunchCount' } as WidgetData;
      expect(
        getTitle(widget, { displayName: ' Lunch Time ' } as FeaturePermission)
      ).toBe('Lunch Time');
      expect(getTitle(widget, { displayName: '  ' } as FeaturePermission)).toBe(
        'Lunch'
      );
    });

    it.each([
      ['lunchCount', 'Lunch'],
      ['checklist', 'Tasks'],
      ['sound', 'Noise'],
      ['random', 'Random'],
      ['calendar', 'Events'],
      ['miniApp', 'Mini Apps'],
      ['classes', 'Class'],
      ['seating-chart', 'Seating'],
      ['smartNotebook', 'Notebook'],
      ['starter-pack', 'Starter Packs'],
      ['talking-tool', 'Student Discourse'],
      ['expectations', 'Expectations'],
    ])('calls a %s widget %s, as the Dock does', (type, name) => {
      expect(getTitle({ type } as WidgetData)).toBe(name);
    });

    it.each(
      [...TOOLS, ...RETIRED_TOOLS]
        .filter((tool) => !tool.type.startsWith('catalyst'))
        .map((tool) => [tool.type, tool.label] as const)
    )('never names %s differently from the Dock', (type, label) => {
      expect(getTitle({ type, config: {} } as unknown as WidgetData)).toBe(
        label
      );
    });

    it('names a placed sticker Sticker', () => {
      expect(getTitle({ type: 'sticker' } as WidgetData)).toBe('Sticker');
    });

    it('returns correct title for catalyst-instruction widget', () => {
      const widget1 = {
        type: 'catalyst-instruction',
        config: { title: 'My Guide' },
      } as WidgetData;
      expect(getTitle(widget1)).toBe('Guide: My Guide');

      const widget2 = {
        type: 'catalyst-instruction',
        config: {},
      } as WidgetData;
      expect(getTitle(widget2)).toBe('Guide: Instruction Guide');
    });

    it('returns correct title for catalyst-visual widget', () => {
      const widget1 = {
        type: 'catalyst-visual',
        config: { title: 'My Anchor' },
      } as WidgetData;
      expect(getTitle(widget1)).toBe('My Anchor');

      const widget2 = {
        type: 'catalyst-visual',
        config: {},
      } as WidgetData;
      expect(getTitle(widget2)).toBe('Visual Anchor');
    });

    it('returns correct title for quiz widget', () => {
      const widget1 = {
        type: 'quiz',
        config: { selectedQuizTitle: 'Math 101' },
      } as WidgetData;
      expect(getTitle(widget1)).toBe('Quiz: Math 101');

      const widget2 = { type: 'quiz', config: {} } as WidgetData;
      expect(getTitle(widget2)).toBe('Quiz');
    });

    it('returns "Timer" for time-tool widget', () => {
      const widget = { type: 'time-tool' } as WidgetData;
      expect(getTitle(widget)).toBe('Timer');
    });

    it.each([
      ['numberLine', 'Number Line'],
      ['mathTools', 'Math'],
      ['qr', 'QR'],
      ['url', 'Links'],
      ['concept-web', 'Concept Web'],
      ['work-symbols', 'Work Symbols'],
      ['need-do-put-then', 'Need / Do / Put / Then'],
    ])('names a %s widget the way the dock does', (type, expected) => {
      expect(getTitle({ type } as WidgetData)).toBe(expected);
    });

    it('spells out an id the dock has no name for', () => {
      expect(getTitle({ type: 'blooms-detail' } as WidgetData)).toBe(
        'Blooms Detail'
      );
      expect(getTitle({ type: 'mathTool' } as WidgetData)).toBe('Math Tool');
    });

    it('returns capitalized type for other widgets', () => {
      const widget = { type: 'clock' } as WidgetData;
      expect(getTitle(widget)).toBe('Clock');
    });

    it('handles empty or null customTitle by falling back to type-based title', () => {
      const widget1 = { customTitle: '', type: 'clock' } as WidgetData;
      const widget2 = {
        customTitle: null,
        type: 'clock',
      } as unknown as WidgetData;
      expect(getTitle(widget1)).toBe('Clock');
      expect(getTitle(widget2)).toBe('Clock');
    });
  });

  describe('getDefaultWidgetConfig', () => {
    it('returns correct defaults for time-tool', () => {
      const config = getDefaultWidgetConfig('time-tool') as TimeToolConfig;
      expect(config.mode).toBe('timer');
    });

    it('returns correct defaults for miniApp', () => {
      const config = getDefaultWidgetConfig('miniApp');
      expect(config).toHaveProperty('activeApp', null);
    });

    it('returns correct defaults for smartNotebook', () => {
      const config = getDefaultWidgetConfig('smartNotebook');
      expect(config).toHaveProperty('activeNotebookId', null);
    });

    it('returns correct defaults for checklist', () => {
      const config = getDefaultWidgetConfig('checklist');
      expect(config).toEqual({
        items: [],
        mode: 'manual',
        firstNames: '',
        lastNames: '',
        completedNames: [],
        scaleMultiplier: 1,
        rosterMode: 'class',
        fontFamily: 'global',
        fontColor: '#334155',
        cardColor: '#ffffff',
        cardOpacity: 1,
      });
    });

    it('returns an empty object when default config is missing or undefined', async () => {
      const { WIDGET_DEFAULTS } = await import('@/config/widgetDefaults');
      const { getDefaultWidgetConfig: localGetDefaultWidgetConfig } =
        await import('@/utils/widgetHelpers');

      const originalClock = WIDGET_DEFAULTS['clock'];
      try {
        WIDGET_DEFAULTS['clock'] = { w: 100, h: 100 };
        const config = localGetDefaultWidgetConfig('clock');
        expect(config).toEqual({});
      } finally {
        WIDGET_DEFAULTS['clock'] = originalClock;
      }
    });

    it('returns empty object for traffic', () => {
      const config = getDefaultWidgetConfig('traffic');
      expect(config).toEqual({});
    });

    it('returns a deep copy to prevent shared state mutations', () => {
      const config1 = getDefaultWidgetConfig('checklist') as ChecklistConfig;
      const config2 = getDefaultWidgetConfig('checklist');

      config1.items.push({ id: '1', text: 'New Item', completed: false });

      expect(config2).toEqual({
        items: [],
        mode: 'manual',
        firstNames: '',
        lastNames: '',
        completedNames: [],
        scaleMultiplier: 1,
        rosterMode: 'class',
        fontFamily: 'global',
        fontColor: '#334155',
        cardColor: '#ffffff',
        cardOpacity: 1,
      });
    });

    it('returns defaults for all supported widget types', () => {
      const types: WidgetType[] = [
        'clock',
        'traffic',
        'text',
        'checklist',
        'random',
        'dice',
        'sound',
        'drawing',
        'qr',
        'embed',
        'poll',
        'webcam',
        'scoreboard',
        'expectations',
        'weather',
        'schedule',
        'calendar',
        'lunchCount',
        'classes',
        'instructionalRoutines',
        'time-tool',
        'miniApp',
      ];
      types.forEach((type) => {
        const config = getDefaultWidgetConfig(type);
        expect(config).toBeDefined();
        expect(typeof config).toBe('object');
      });
    });
  });

  describe('createBoardSnapshot', () => {
    it('creates a board snapshot by omitting ids and cloning configs', () => {
      const widgets: WidgetData[] = [
        {
          id: 'widget-1',
          type: 'text',
          x: 0,
          y: 0,
          w: 2,
          h: 2,
          config: { content: 'hello' },
        } as unknown as WidgetData,
      ];

      const snapshot = createBoardSnapshot(widgets);

      expect(snapshot).toHaveLength(1);
      expect(snapshot[0]).not.toHaveProperty('id');
      expect(snapshot[0].type).toBe('text');
      expect(snapshot[0].config).toEqual({ content: 'hello' });

      expect(snapshot[0].config).not.toBe(widgets[0].config);
    });

    it('leaves student names out of the snapshot', () => {
      const widgets = [
        {
          id: 'r',
          type: 'random',
          x: 0,
          y: 0,
          w: 2,
          h: 2,
          config: { mode: 'single', firstNames: 'Ada\nBo', lastResult: 'Ada' },
        },
        {
          id: 's',
          type: 'stations',
          x: 0,
          y: 0,
          w: 2,
          h: 2,
          config: { rosterMode: 'custom', assignments: { Ada: 'st-1' } },
        },
        {
          id: 'b',
          type: 'scoreboard',
          x: 0,
          y: 0,
          w: 2,
          h: 2,
          config: { teams: [{ id: 'pin-01', name: 'Ada Lovelace', score: 3 }] },
        },
      ] as unknown as WidgetData[];

      const [random, stations, scoreboard] = createBoardSnapshot(widgets);

      expect(random.config).toEqual({ mode: 'single' });
      expect(stations.config).toEqual({ rosterMode: 'custom' });
      expect(scoreboard.config).toEqual({ teams: [] });
      expect(JSON.stringify(widgets[0].config)).toContain('Ada');
    });
  });
});
