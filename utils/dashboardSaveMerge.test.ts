import { describe, it, expect } from 'vitest';
import {
  DASHBOARD_FIELDS,
  mergeConfigByKey,
  mergeDashboardForSave,
  serializeDashboardField,
  type SaveBaseline,
} from './dashboardSaveMerge';
import { stableStringify } from './stableStringify';
import type { Dashboard, WidgetConnection, WidgetData } from '@/types';

const textOf = (w: WidgetData) => (w.config as { text: string }).text;

const widget = (id: string, text: string, extra: Partial<WidgetData> = {}) =>
  ({
    id,
    type: 'text',
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    z: 1,
    config: { text },
    ...extra,
  }) as WidgetData;

const board = (widgets: WidgetData[], extra: Partial<Dashboard> = {}) => ({
  id: 'd1',
  name: 'Board',
  background: 'bg-slate-900',
  widgets,
  createdAt: 1,
  ...extra,
});

const baselineOf = (d: Dashboard): SaveBaseline => ({
  widgets: JSON.parse(JSON.stringify(d.widgets)) as WidgetData[],
  background: d.background,
  name: d.name,
  libraryOrder: JSON.stringify(d.libraryOrder ?? []),
  settings: stableStringify(d.settings ?? {}),
  dashboardFields: Object.fromEntries(
    DASHBOARD_FIELDS.map((f) => [f, serializeDashboardField(d[f])])
  ),
});

describe('mergeDashboardForSave', () => {
  it("keeps Claude's server marks when this device never touched them", () => {
    const base = board([widget('a', 'a0')]);
    const local = board([widget('a', 'a-local')]);
    const server = board([widget('a', 'a0')], {
      claudeEditedAt: 50,
      claudeAction: 'edited',
      claudeUnseen: true,
    });

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.claudeEditedAt).toBe(50);
    expect(merged.claudeAction).toBe('edited');
    expect(merged.claudeUnseen).toBe(true);
  });

  it('keeps a connection added elsewhere while this device runs another', () => {
    const connection = (id: string, stepIndex?: number): WidgetConnection => ({
      id,
      kind: 'sequence',
      steps: [],
      repeat: 'once',
      ...(stepIndex !== undefined && {
        run: { deviceId: 'd', stepIndex, stepStartedAt: 1, loops: 0 },
      }),
    });
    const base = board([], {
      connections: [connection('c1', 0), connection('gone')],
    });
    const local = board([], {
      connections: [connection('c1', 1), connection('gone')],
    });
    const server = board([], {
      connections: [connection('c1', 0), connection('added')],
    });

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.connections).toEqual([
      connection('c1', 1),
      connection('added'),
    ]);
  });

  it('still removes a connection deleted on this device', () => {
    const kept: WidgetConnection = {
      id: 'f',
      kind: 'follow',
      leaderId: 'a',
      followerId: 'b',
    };
    const base = board([], { connections: [kept] });
    const merged = mergeDashboardForSave(
      board([], { connections: [] }),
      base,
      baselineOf(base)
    );

    expect(merged.connections).toEqual([]);
  });

  it("keeps another device's trigger claim when this device saves a stale copy", () => {
    const base = board([], { triggerClaims: { r1: 100 } });
    const local = board([], { triggerClaims: { r1: 100 } });
    const server = board([], { triggerClaims: { r1: 200 } });

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.triggerClaims).toEqual({ r1: 200 });
  });

  it('keeps a badge this device cleared', () => {
    const base = board([], { claudeUnseen: true, claudeEditedAt: 50 });
    const local = board([], { claudeEditedAt: 50 });
    const server = board([], { claudeUnseen: true, claudeEditedAt: 50 });

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.claudeUnseen).toBeUndefined();
  });

  it('keeps local edits and takes server edits for untouched widgets', () => {
    const base = board([widget('a', 'a0'), widget('b', 'b0')]);
    const local = board([widget('a', 'a-local'), widget('b', 'b0')]);
    const server = board([widget('a', 'a0'), widget('b', 'b-server')]);

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.widgets.map(textOf)).toEqual(['a-local', 'b-server']);
  });

  it('takes the server layout for a widget only edited remotely and keeps local pixels', () => {
    const base = board([widget('a', 'a0', { xProp: 0.1 })]);
    const local = board([widget('a', 'a0', { xProp: 0.1, x: 42 })]);
    const server = board([widget('a', 'a0', { xProp: 0.5, x: 900 })]);

    const [a] = mergeDashboardForSave(local, server, baselineOf(base)).widgets;

    expect(a.xProp).toBe(0.5);
    expect(a.x).toBe(42);
  });

  it('keeps the later use stamp from either copy', () => {
    const base = board([widget('a', 'a0'), widget('b', 'b0')]);
    const local = board([
      widget('a', 'a0', { lastUse: { uid: 'u', at: 5 } }),
      widget('b', 'b0', { lastUse: { uid: 'u', at: 1 } }),
    ]);
    const server = board([
      widget('a', 'a0', { lastUse: { uid: 'u', at: 2 } }),
      widget('b', 'b0', { lastUse: { uid: 'u', at: 9 } }),
    ]);

    const [a, b] = mergeDashboardForSave(
      local,
      server,
      baselineOf(base)
    ).widgets;

    expect(a.lastUse?.at).toBe(5);
    expect(b.lastUse?.at).toBe(9);
  });

  it('honours remote adds and deletes, and keeps local adds and deletes', () => {
    const base = board([widget('gone-remote', 'x'), widget('gone-local', 'y')]);
    const local = board([widget('gone-remote', 'x'), widget('new-local', 'l')]);
    const server = board([
      widget('gone-local', 'y'),
      widget('new-remote', 'r'),
    ]);

    const ids = mergeDashboardForSave(
      local,
      server,
      baselineOf(base)
    ).widgets.map((w) => w.id);

    expect(ids).toEqual(['new-local', 'new-remote']);
  });

  it('merges top-level fields the same way', () => {
    const base = board([], { settings: { spotlight: false } as never });
    const local = board([], {
      name: 'Renamed locally',
      settings: { spotlight: false } as never,
    });
    const server = board([], {
      background: 'bg-red-500',
      settings: { spotlight: true } as never,
    });

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.name).toBe('Renamed locally');
    expect(merged.background).toBe('bg-red-500');
    expect(merged.settings).toEqual({ spotlight: true });
  });

  it('takes the server value for board fields this device has not touched', () => {
    const base = board([], { isPinned: false, collectionId: null, order: 0 });
    const local = board([], { isPinned: false, collectionId: null, order: 5 });
    const server = board([], { isPinned: true, collectionId: 'c1', order: 0 });

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.isPinned).toBe(true);
    expect(merged.collectionId).toBe('c1');
    expect(merged.order).toBe(5);
  });

  it('keeps local board fields when the baseline does not describe them', () => {
    const base = board([], { isPinned: true });
    const local = board([], { isPinned: true });
    const server = board([], { isPinned: false });

    const merged = mergeDashboardForSave(local, server, {
      ...baselineOf(base),
      dashboardFields: {},
    });

    expect(merged.isPinned).toBe(true);
  });

  it('takes remote board ink this device has not drawn over', () => {
    const ink = (n: number) =>
      ({ objects: [{ id: `o${n}` }], updatedAt: n }) as never;
    const base = board([], { annotationOverlay: ink(1) });
    const local = board([], { annotationOverlay: ink(1) });
    const server = board([], { annotationOverlay: ink(2) });

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.annotationOverlay?.updatedAt).toBe(2);
  });

  it('keeps board ink drawn locally since the baseline', () => {
    const ink = (n: number) =>
      ({ objects: [{ id: `o${n}` }], updatedAt: n }) as never;
    const base = board([], { annotationOverlay: ink(1) });
    const local = board([], { annotationOverlay: ink(3) });
    const server = board([], { annotationOverlay: ink(2) });

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.annotationOverlay?.updatedAt).toBe(3);
  });

  it('accepts server settings and libraryOrder when the baseline captured them as undefined', () => {
    const local = board([]);
    const server = board([], {
      settings: { spotlight: true } as never,
      libraryOrder: ['text'],
    });

    const merged = mergeDashboardForSave(local, server, {
      ...baselineOf(board([])),
      libraryOrder: undefined as unknown as string,
      settings: undefined as unknown as string,
    });

    expect(merged.settings).toEqual({ spotlight: true });
    expect(merged.libraryOrder).toEqual(['text']);
  });

  it('takes a remote config edit for a version-less widget whose local copy is only key-reordered', () => {
    const base = board([
      widget('a', 'x', { config: { text: 'x', color: 'red' } }),
    ]);
    const local = board([
      widget('a', 'x', { config: { color: 'red', text: 'x' } }),
    ]);
    const server = board([
      widget('a', 'x', { config: { color: 'blue', text: 'x' } }),
    ]);

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.widgets[0].config).toEqual({ color: 'blue', text: 'x' });
  });

  it('takes a remote annotation edit when the local copy is unchanged but key-reordered', () => {
    const path = (color: string, reordered = false) =>
      reordered
        ? { width: 2, color, points: [] }
        : { points: [], color, width: 2 };
    const base = board([
      widget('a', 'x', {
        annotation: { mode: 'window', paths: [path('red')] },
      }),
    ]);
    const local = board([
      widget('a', 'x', {
        annotation: { paths: [path('red', true)], mode: 'window' },
      }),
    ]);
    const server = board([
      widget('a', 'x', {
        annotation: { mode: 'window', paths: [path('blue')] },
      }),
    ]);

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.widgets[0].annotation).toEqual(server.widgets[0].annotation);
  });

  it('treats an absent field and an explicit null as the same baseline value', () => {
    const base = board([]);
    const local = board([]);
    const server = board([], { thumbnailUrl: 'https://example.test/t.png' });

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.thumbnailUrl).toBe('https://example.test/t.png');
  });

  it('takes a remote object-field edit when the local copy is unchanged but key-reordered', () => {
    const base = board([], {
      globalStyle: { fontFamily: 'Lexend', fontColor: '#fff' } as never,
    });
    const local = board([], {
      globalStyle: { fontColor: '#fff', fontFamily: 'Lexend' } as never,
    });
    const server = board([], {
      globalStyle: {
        fontColor: '#fff',
        fontFamily: 'Lexend',
        cardColor: '#000',
      } as never,
    });

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.globalStyle).toEqual(server.globalStyle);
  });

  it('takes a remote settings edit when the local copy is unchanged but key-reordered', () => {
    const base = board([], {
      settings: {
        disableCloseConfirmation: true,
        remoteControlEnabled: false,
      },
    });
    const local = board([], {
      settings: {
        remoteControlEnabled: false,
        disableCloseConfirmation: true,
      },
    });
    const server = board([], {
      settings: {
        disableCloseConfirmation: true,
        remoteControlEnabled: true,
      },
    });

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.settings).toEqual(server.settings);
  });
});

describe('configVersion travels with config', () => {
  it('takes the server stamp whenever it takes the server config', () => {
    const base = board([widget('w1', 'a', { configVersion: 1 })]);
    const local = board([widget('w1', 'a', { configVersion: 1 })]);
    const server = board([widget('w1', 'server', { configVersion: 0 })]);

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(textOf(merged.widgets[0])).toBe('server');
    expect(merged.widgets[0].configVersion).toBe(0);
  });

  it('keeps the local stamp when the local config wins', () => {
    const base = board([widget('w1', 'a', { configVersion: 0 })]);
    const local = board([widget('w1', 'local', { configVersion: 1 })]);
    const server = board([widget('w1', 'server', { configVersion: 0 })]);

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(textOf(merged.widgets[0])).toBe('local');
    expect(merged.widgets[0].configVersion).toBe(1);
  });
});

describe('config merges per key', () => {
  const lunch = (version: number, config: Record<string, unknown>) =>
    ({
      ...widget('w1', ''),
      type: 'lunchCount',
      version,
      config,
    }) as WidgetData;

  it('keeps names moved on another device when this one only refreshed the menu', () => {
    const base = board([lunch(3, { assignments: {} })]);
    const local = board([lunch(4, { assignments: {}, cachedMenu: 'today' })]);
    const server = board([
      lunch(8, { assignments: { s1: 'hot', s2: 'home' } }),
    ]);

    const merged = mergeDashboardForSave(local, server, baselineOf(base));

    expect(merged.widgets[0].config).toEqual({
      assignments: { s1: 'hot', s2: 'home' },
      cachedMenu: 'today',
    });
  });

  it('keeps a local removal of a key', () => {
    const { config } = mergeConfigByKey(
      { b: 2 },
      { a: 1, b: 1, c: 3 },
      { a: 1, b: 1 }
    );

    expect(config).toEqual({ b: 2, c: 3 });
  });

  it('returns a baseline that only holds back the locally changed keys', () => {
    const { baseline } = mergeConfigByKey(
      { a: 'local', b: 1 },
      { a: 'server', b: 'server' },
      { a: 'old', b: 1 }
    );

    expect(baseline).toEqual({ a: 'old', b: 'server' });
  });

  it('keeps a local PII key the server copy never holds', () => {
    const { config } = mergeConfigByKey(
      { firstNames: 'Ann', mode: 'pick' },
      { mode: 'groups' },
      { firstNames: 'Ann', mode: 'pick' },
      new Set(['firstNames'])
    );

    expect(config).toEqual({ firstNames: 'Ann', mode: 'groups' });
  });
});
