import { describe, it, expect, vi, beforeEach } from 'vitest';
import { migrateWidget, migrateLocalStorageToFirestore } from './migration';
import {
  WidgetData,
  Dashboard,
  TextConfig,
  DrawingConfig,
  PollConfig,
} from '@/types';

describe('migration', () => {
  describe('migrateWidget', () => {
    it('migrates legacy timer widget to time-tool', () => {
      const legacyWidget = {
        id: '123',
        type: 'timer',
        config: { duration: 300 },
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
      } as unknown as WidgetData;

      const newWidget = migrateWidget(legacyWidget);

      expect(newWidget.type).toBe('time-tool');
      expect(newWidget.config).toMatchObject({
        mode: 'timer',
        duration: 300,
        elapsedTime: 300,
        visualType: 'digital',
      });
    });

    it('migrates legacy stopwatch widget to time-tool', () => {
      const legacyWidget = {
        id: '123',
        type: 'stopwatch',
        config: {},
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
      } as unknown as WidgetData;

      const newWidget = migrateWidget(legacyWidget);

      expect(newWidget.type).toBe('time-tool');
      expect(newWidget.config).toMatchObject({
        mode: 'stopwatch',
        duration: 0,
        elapsedTime: 0,
      });
    });

    it('sanitizes text widget content', () => {
      const dangerousWidget = {
        id: '123',
        type: 'text',
        config: { content: 'Safe<script>alert(1)</script>' },
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
      } as unknown as WidgetData;

      const newWidget = migrateWidget(dangerousWidget);

      expect(newWidget.type).toBe('text');
      expect((newWidget.config as TextConfig).content).toBe('Safe');
    });

    it('fixes both dimensions when both are corrupted', () => {
      const widget = {
        id: '123',
        type: 'clock',
        config: {},
        x: 0,
        y: 0,
        w: 3,
        h: 2,
        z: 1,
      } as unknown as WidgetData;

      const result = migrateWidget(widget);
      expect(result.w).toBeGreaterThanOrEqual(30);
      expect(result.h).toBeGreaterThanOrEqual(30);
    });

    it('fixes only the corrupted dimension, preserving the valid one', () => {
      const widget = {
        id: '123',
        type: 'clock',
        config: {},
        x: 0,
        y: 0,
        w: 5,
        h: 200,
        z: 1,
      } as unknown as WidgetData;

      const result = migrateWidget(widget);
      expect(result.w).toBeGreaterThanOrEqual(30);
      expect(result.h).toBe(200);
    });

    it('fixes dimensions on a legacy timer migration', () => {
      const widget = {
        id: '123',
        type: 'timer',
        config: { duration: 300 },
        x: 0,
        y: 0,
        w: 3,
        h: 2,
        z: 1,
      } as unknown as WidgetData;

      const result = migrateWidget(widget);
      expect(result.type).toBe('time-tool');
      expect(result.w).toBeGreaterThanOrEqual(30);
      expect(result.h).toBeGreaterThanOrEqual(30);
    });

    it('uses WIDGET_DEFAULTS size when available and valid', () => {
      const widget = {
        id: '123',
        type: 'graphic-organizer',
        config: {},
        x: 0,
        y: 0,
        w: 8,
        h: 6,
        z: 1,
      } as unknown as WidgetData;

      const result = migrateWidget(widget);
      expect(result.w).toBe(800);
      expect(result.h).toBe(600);
    });

    it('returns other widgets unchanged apart from the configVersion stamp', () => {
      const widget = {
        id: '123',
        type: 'clock',
        config: { format24: true },
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
      } as WidgetData;

      const newWidget = migrateWidget(widget);
      expect(newWidget).toEqual({ ...widget, configVersion: 0 });
    });

    it('gives a pageless drawing the same page id on every call', () => {
      const widget = {
        id: 'sketch',
        type: 'drawing',
        config: {
          paths: [{ points: [{ x: 1, y: 2 }], color: '#000', width: 2 }],
        },
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
      } as WidgetData;

      const first = migrateWidget(widget);
      expect(migrateWidget(widget)).toEqual(first);
      const pages = (first.config as DrawingConfig).pages ?? [];
      expect(pages[0].id).toBe('sketch-page-0');
      expect(pages[0].objects[0].id).toBe('sketch-path-0');
    });

    it('keeps existing drawing page ids', () => {
      const widget = {
        id: 'sketch',
        type: 'drawing',
        config: {
          mode: 'pen',
          pages: [
            { id: 'kept', objects: [], background: 'blank' },
            { objects: [], background: 'grid' },
          ],
        },
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
      } as unknown as WidgetData;

      const pages = (migrateWidget(widget).config as DrawingConfig).pages ?? [];
      expect(pages.map((p) => p.id)).toEqual(['kept', 'sketch-page-1']);
    });

    it('never gives a drawing page an id another page already has', () => {
      const widget = {
        id: 'sketch',
        type: 'drawing',
        config: {
          mode: 'pen',
          pages: [
            { objects: [], background: 'blank' },
            { id: 'sketch-page-0', objects: [], background: 'blank' },
            { objects: [], background: 'blank' },
            { id: 'sketch-page-2', objects: [], background: 'blank' },
          ],
        },
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
      } as unknown as WidgetData;

      const first = migrateWidget(widget);
      expect(migrateWidget(widget)).toEqual(first);
      const pages = (first.config as DrawingConfig).pages ?? [];
      expect(pages.map((p) => p.id)).toEqual([
        'sketch-page-0-2',
        'sketch-page-0',
        'sketch-page-2-2',
        'sketch-page-2',
      ]);
    });

    it('never gives a poll question or option an id that is already taken', () => {
      const widget = {
        id: 'poll-3',
        type: 'poll',
        config: {
          questions: [
            {
              question: 'Q1',
              options: [
                { label: 'A', votes: 0 },
                { id: 'poll-3-q-1-opt-0', label: 'B', votes: 0 },
              ],
            },
            {
              id: 'poll-3-q-0',
              question: 'Q2',
              options: [
                { label: 'C', votes: 0 },
                { id: 'poll-3-q-0-opt-0', label: 'D', votes: 0 },
              ],
            },
          ],
        },
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
      } as unknown as WidgetData;

      const first = migrateWidget(widget);
      expect(migrateWidget(widget)).toEqual(first);
      const questions = (first.config as PollConfig).questions ?? [];
      expect(questions.map((q) => q.id)).toEqual([
        'poll-3-q-0-2',
        'poll-3-q-0',
      ]);
      expect(questions[0].options.map((o) => o.id)).toEqual([
        'poll-3-q-0-2-opt-0',
        'poll-3-q-1-opt-0',
      ]);
      expect(questions[1].options.map((o) => o.id)).toEqual([
        'poll-3-q-0-opt-0-2',
        'poll-3-q-0-opt-0',
      ]);
    });

    it('never gives a legacy poll option an id another option already has', () => {
      const widget = {
        id: 'poll-4',
        type: 'poll',
        config: {
          question: 'Q',
          options: [
            { label: 'A', votes: 0 },
            { id: 'poll-4-opt-0', label: 'B', votes: 0 },
          ],
        },
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
      } as unknown as WidgetData;

      const first = migrateWidget(widget);
      expect(migrateWidget(widget)).toEqual(first);
      expect(
        ((first.config as PollConfig).options ?? []).map((o) => o.id)
      ).toEqual(['poll-4-opt-0-2', 'poll-4-opt-0']);
    });

    it('fills missing poll ids the same way on every call and keeps existing ones', () => {
      const widget = {
        id: 'poll-1',
        type: 'poll',
        config: {
          questions: [
            {
              question: 'Q1',
              options: [
                { label: 'A', votes: 0 },
                { id: 'kept', label: 'B', votes: 0 },
              ],
            },
            {
              id: 'q2',
              question: 'Q2',
              options: [{ label: 'C', votes: 0 }],
            },
          ],
        },
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
      } as unknown as WidgetData;

      const first = migrateWidget(widget);
      expect(migrateWidget(widget)).toEqual(first);
      const questions = (first.config as PollConfig).questions ?? [];
      expect(questions.map((q) => q.id)).toEqual(['poll-1-q-0', 'q2']);
      expect(questions[0].options.map((o) => o.id)).toEqual([
        'poll-1-q-0-opt-0',
        'kept',
      ]);
      expect(questions[1].options.map((o) => o.id)).toEqual(['q2-opt-0']);
    });

    it('fills missing legacy poll option ids the same way on every call', () => {
      const widget = {
        id: 'poll-2',
        type: 'poll',
        config: {
          question: 'Q',
          options: [
            { label: 'A', votes: 0 },
            { id: 'kept', label: 'B', votes: 0 },
          ],
        },
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        z: 1,
      } as unknown as WidgetData;

      const first = migrateWidget(widget);
      expect(migrateWidget(widget)).toEqual(first);
      expect(
        ((first.config as PollConfig).options ?? []).map((o) => o.id)
      ).toEqual(['poll-2-opt-0', 'kept']);
    });
  });

  describe('migrateLocalStorageToFirestore', () => {
    beforeEach(() => {
      localStorage.clear();
      vi.restoreAllMocks();
    });

    it('migrates dashboards and clears local storage', async () => {
      const dashboards = [
        { id: 'd1', name: 'Board 1' },
        { id: 'd2', name: 'Board 2' },
      ] as Dashboard[];

      localStorage.setItem('classroom_dashboards', JSON.stringify(dashboards));

      const saveDashboard = vi.fn().mockResolvedValue(undefined);
      const userId = 'user123';

      const count = await migrateLocalStorageToFirestore(userId, saveDashboard);

      expect(count).toBe(2);
      expect(saveDashboard).toHaveBeenCalledTimes(2);
      expect(saveDashboard).toHaveBeenCalledWith(dashboards[0]);
      expect(saveDashboard).toHaveBeenCalledWith(dashboards[1]);
      expect(localStorage.getItem('classroom_dashboards')).toBeNull();
    });

    it('does nothing if local storage is empty', async () => {
      const saveDashboard = vi.fn();
      const count = await migrateLocalStorageToFirestore('u1', saveDashboard);

      expect(count).toBe(0);
      expect(saveDashboard).not.toHaveBeenCalled();
    });

    it('handles json parse error', async () => {
      localStorage.setItem('classroom_dashboards', 'invalid-json');
      const saveDashboard = vi.fn();

      await expect(
        migrateLocalStorageToFirestore('u1', saveDashboard)
      ).rejects.toThrow();
      expect(saveDashboard).not.toHaveBeenCalled();
    });
  });
});
