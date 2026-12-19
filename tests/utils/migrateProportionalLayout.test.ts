import { describe, it, expect } from 'vitest';
import {
  widgetNeedsProportionalMigration,
  migrateWidgetToProportional,
  migrateDashboardWidgets,
  hydrateWidgetPixels,
} from '@/utils/migrateProportionalLayout';
import {
  REFERENCE_VIEWPORT,
  getSafeViewport,
} from '@/utils/proportionalLayout';
import { SNAP_LAYOUT_CONSTANTS } from '@/utils/layoutMath';
import type { WidgetData } from '@/types';

const PADDING = SNAP_LAYOUT_CONSTANTS.PADDING;

const baseWidget = (overrides: Partial<WidgetData> = {}): WidgetData => ({
  id: 'w1',
  type: 'clock',
  x: 100,
  y: 100,
  w: 200,
  h: 200,
  z: 1,
  flipped: false,
  config: { format24: true, showSeconds: true },
  ...overrides,
});

describe('widgetNeedsProportionalMigration', () => {
  it('flags legacy widgets (no proportional fields)', () => {
    expect(widgetNeedsProportionalMigration(baseWidget())).toBe(true);
  });

  it('passes through fully migrated widgets', () => {
    const migrated = baseWidget({
      x: 50,
      y: 50,
      w: 200,
      h: 200,
      xProp: 0.1,
      yProp: 0.1,
      wProp: 0.2,
      hProp: 0.2,
      aspectRatio: 1,
    });
    expect(widgetNeedsProportionalMigration(migrated)).toBe(false);
  });

  it('flags widgets whose w/h still look like pixels even if proportional fields exist', () => {
    const stale = baseWidget({
      w: 200, // pixel
      h: 200,
      xProp: 0.1,
      yProp: 0.1,
      wProp: 200, // also pixel — clearly stale
      hProp: 200,
      aspectRatio: 1,
    });
    expect(widgetNeedsProportionalMigration(stale)).toBe(true);
  });

  it('flags widgets whose x/y positions still look like pixels even when w/h are proportional', () => {
    const stalePosition = baseWidget({
      x: 300,
      y: 150,
      w: 200,
      h: 200,
      xProp: 300, // clearly a pixel value, not a proportion
      yProp: 150, // clearly a pixel value, not a proportion
      wProp: 0.15, // looks like a valid proportion
      hProp: 0.18, // looks like a valid proportion
      aspectRatio: 1,
    });
    expect(widgetNeedsProportionalMigration(stalePosition)).toBe(true);
  });

  it('flags widgets with negative pixel-valued xProp/yProp (drag-past-edge case)', () => {
    const negativeStale = baseWidget({
      x: -150,
      y: -120,
      w: 200,
      h: 200,
      xProp: -150,
      yProp: -120,
      wProp: 0.15,
      hProp: 0.18,
      aspectRatio: 1,
    });
    expect(widgetNeedsProportionalMigration(negativeStale)).toBe(true);
  });

  it('flags widgets with negative pixel-valued wProp/hProp (corrupt-dimension case)', () => {
    const negativeDimension = baseWidget({
      x: 100,
      y: 100,
      w: 200,
      h: 200,
      xProp: 0.05,
      yProp: 0.09,
      wProp: -400, // corrupt negative pixel value masquerading as a proportion
      hProp: -300, // corrupt negative pixel value masquerading as a proportion
      aspectRatio: 1,
    });
    expect(widgetNeedsProportionalMigration(negativeDimension)).toBe(true);
  });

  it('flags widgets with non-positive proportion-sized wProp/hProp (0 or small negative)', () => {
    const zeroWidth = baseWidget({
      x: 100,
      y: 100,
      w: 200,
      h: 200,
      xProp: 0.05,
      yProp: 0.09,
      wProp: 0, // zero width can never be a valid proportion
      hProp: 0.18,
      aspectRatio: 1,
    });
    expect(widgetNeedsProportionalMigration(zeroWidth)).toBe(true);

    const smallNegativeHeight = baseWidget({
      x: 100,
      y: 100,
      w: 200,
      h: 200,
      xProp: 0.05,
      yProp: 0.09,
      wProp: 0.15,
      hProp: -0.5, // small negative slips past Math.abs(v) <= 1.5
      aspectRatio: 1,
    });
    expect(widgetNeedsProportionalMigration(smallNegativeHeight)).toBe(true);
  });

  it('flags widgets with non-finite proportional fields (NaN / Infinity)', () => {
    const nanWidget = baseWidget({
      x: 100,
      y: 100,
      w: 200,
      h: 200,
      xProp: Number.NaN,
      yProp: 0.1,
      wProp: 0.15,
      hProp: 0.18,
      aspectRatio: 1,
    });
    expect(widgetNeedsProportionalMigration(nanWidget)).toBe(true);

    const infinityWidget = baseWidget({
      x: 100,
      y: 100,
      w: 200,
      h: 200,
      xProp: 0.1,
      yProp: 0.1,
      wProp: Number.POSITIVE_INFINITY,
      hProp: 0.18,
      aspectRatio: 1,
    });
    expect(widgetNeedsProportionalMigration(infinityWidget)).toBe(true);
  });

  it('flags widgets with a non-finite or non-positive aspectRatio even when proportional fields are valid', () => {
    const validProps = {
      xProp: 0.1,
      yProp: 0.1,
      wProp: 0.3,
      hProp: 0.3,
    };

    expect(
      widgetNeedsProportionalMigration(
        baseWidget({ ...validProps, aspectRatio: Number.NaN })
      )
    ).toBe(true);

    expect(
      widgetNeedsProportionalMigration(
        baseWidget({ ...validProps, aspectRatio: Number.POSITIVE_INFINITY })
      )
    ).toBe(true);

    expect(
      widgetNeedsProportionalMigration(
        baseWidget({ ...validProps, aspectRatio: 0 })
      )
    ).toBe(true);

    expect(
      widgetNeedsProportionalMigration(
        baseWidget({ ...validProps, aspectRatio: -1 })
      )
    ).toBe(true);
  });

  it('re-migration of a widget with NaN aspectRatio produces a finite, positive aspectRatio', () => {
    const widget = baseWidget({
      x: 100,
      y: 100,
      w: 280,
      h: 140,
      xProp: 0.1,
      yProp: 0.1,
      wProp: 0.3,
      hProp: 0.3,
      aspectRatio: Number.NaN,
    });
    const out = migrateWidgetToProportional(widget, 1920, 1080);
    expect(Number.isFinite(out.aspectRatio)).toBe(true);
    expect((out.aspectRatio as number) > 0).toBe(true);
    expect(out.aspectRatio).toBeCloseTo(280 / 140, 6);
    expect(out.xProp).toBeCloseTo(0.1, 6);
    expect(out.yProp).toBeCloseTo(0.1, 6);
    expect(out.wProp).toBeCloseTo(0.3, 6);
    expect(out.hProp).toBeCloseTo(0.3, 6);
  });
});

describe('migrateWidgetToProportional', () => {
  it('uses the saved viewport when valid', () => {
    const w = baseWidget({ x: 0, y: 0, w: 480, h: 270 });
    const out = migrateWidgetToProportional(w, 1920, 1080);
    const { safeW, safeH } = getSafeViewport(1920, 1080);
    expect(out.wProp).toBeCloseTo(480 / safeW, 6);
    expect(out.hProp).toBeCloseTo(270 / safeH, 6);
    expect(out.aspectRatio).toBeCloseTo(480 / 270, 6);
  });

  it('falls back to REFERENCE_VIEWPORT when saved viewport is missing', () => {
    const w = baseWidget({ x: 0, y: 0, w: 200, h: 200 });
    const out = migrateWidgetToProportional(w, undefined, undefined);
    const { safeW, safeH } = getSafeViewport(
      REFERENCE_VIEWPORT.w,
      REFERENCE_VIEWPORT.h
    );
    expect(out.wProp).toBeCloseTo(200 / safeW, 6);
    expect(out.hProp).toBeCloseTo(200 / safeH, 6);
  });

  it('falls back to REFERENCE_VIEWPORT when saved viewport is corrupted (<300px)', () => {
    const w = baseWidget({ x: 0, y: 0, w: 200, h: 200 });
    const out = migrateWidgetToProportional(w, 100, 100);
    const { safeW } = getSafeViewport(
      REFERENCE_VIEWPORT.w,
      REFERENCE_VIEWPORT.h
    );
    expect(out.wProp).toBeCloseTo(200 / safeW, 6);
  });

  it('handles zero-height widgets without producing NaN', () => {
    const w = baseWidget({ w: 200, h: 0 });
    const out = migrateWidgetToProportional(w, 1920, 1080);
    expect(Number.isFinite(out.aspectRatio)).toBe(true);
    expect(Number.isFinite(out.wProp)).toBe(true);
    expect(Number.isFinite(out.hProp)).toBe(true);
  });

  it('handles NaN/Infinity inputs without producing NaN proportions', () => {
    const w = baseWidget({ x: NaN, y: NaN, w: NaN, h: NaN });
    const out = migrateWidgetToProportional(w, 1920, 1080);
    expect(Number.isFinite(out.xProp)).toBe(true);
    expect(Number.isFinite(out.yProp)).toBe(true);
    expect(Number.isFinite(out.wProp)).toBe(true);
    expect(Number.isFinite(out.hProp)).toBe(true);
  });

  it('preserves all non-positional widget fields', () => {
    const w = baseWidget({
      flipped: true,
      isLocked: true,
      isPinned: true,
      groupId: 'g1',
      version: 5,
    });
    const out = migrateWidgetToProportional(w, 1920, 1080);
    expect(out.flipped).toBe(true);
    expect(out.isLocked).toBe(true);
    expect(out.isPinned).toBe(true);
    expect(out.groupId).toBe('g1');
    expect(out.version).toBe(5);
    expect(out.config).toBe(w.config);
  });

  it('converts known pixel coordinates to correct proportional values on 1920×1080', () => {
    const vpW = 1920;
    const vpH = 1080;
    const { safeW, safeH } = getSafeViewport(vpW, vpH);
    const w = baseWidget({ x: 200, y: 100, w: 400, h: 300 });
    const out = migrateWidgetToProportional(w, vpW, vpH);
    expect(out.xProp).toBeCloseTo((200 - PADDING) / safeW, 6);
    expect(out.yProp).toBeCloseTo((100 - PADDING) / safeH, 6);
    expect(out.wProp).toBeCloseTo(400 / safeW, 6);
    expect(out.hProp).toBeCloseTo(300 / safeH, 6);
    expect(out.aspectRatio).toBeCloseTo(400 / 300, 6);
  });

  it('round-trips pixel → proportion → pixel correctly (same viewport)', () => {
    const vpW = 1920;
    const vpH = 1080;
    const pixelX = 200;
    const pixelY = 100;
    const pixelW = 400;
    const pixelH = 300;
    const w = baseWidget({ x: pixelX, y: pixelY, w: pixelW, h: pixelH });
    const migrated = migrateWidgetToProportional(w, vpW, vpH);
    const hydrated = hydrateWidgetPixels(migrated, vpW, vpH, 'fill');
    expect(hydrated.x).toBe(pixelX);
    expect(hydrated.y).toBe(pixelY);
    expect(hydrated.w).toBe(pixelW);
    expect(hydrated.h).toBe(pixelH);
  });

  it('converts (x=300, y=150, w=280, h=140) on 1920×1080 to exact proportional values', () => {
    const vpW = 1920;
    const vpH = 1080;
    const { safeW, safeH } = getSafeViewport(vpW, vpH);
    const w = baseWidget({ x: 300, y: 150, w: 280, h: 140 });
    const out = migrateWidgetToProportional(w, vpW, vpH);

    const expectedXProp = (300 - PADDING) / safeW;
    const expectedYProp = (150 - PADDING) / safeH;
    const expectedWProp = 280 / safeW;
    const expectedHProp = 140 / safeH;
    const expectedAspect = 280 / 140;

    expect(out.xProp).toBeCloseTo(expectedXProp, 6);
    expect(out.yProp).toBeCloseTo(expectedYProp, 6);
    expect(out.wProp).toBeCloseTo(expectedWProp, 6);
    expect(out.hProp).toBeCloseTo(expectedHProp, 6);
    expect(out.aspectRatio).toBeCloseTo(expectedAspect, 6);

    expect(out.xProp).toBeCloseTo(284 / 1888, 6);
    expect(out.yProp).toBeCloseTo(134 / 1048, 6);
    expect(out.wProp).toBeCloseTo(280 / 1888, 6);
    expect(out.hProp).toBeCloseTo(140 / 1048, 6);
  });

  it('converts (x=300, y=150, w=280, h=140) on 1366×768 to exact proportional values', () => {
    const vpW = 1366;
    const vpH = 768;
    const { safeW, safeH } = getSafeViewport(vpW, vpH);
    const w = baseWidget({ x: 300, y: 150, w: 280, h: 140 });
    const out = migrateWidgetToProportional(w, vpW, vpH);

    expect(out.xProp).toBeCloseTo((300 - PADDING) / safeW, 6);
    expect(out.yProp).toBeCloseTo((150 - PADDING) / safeH, 6);
    expect(out.wProp).toBeCloseTo(280 / safeW, 6);
    expect(out.hProp).toBeCloseTo(140 / safeH, 6);
    expect(out.aspectRatio).toBeCloseTo(2, 6);
    const { safeW: refSafeW } = getSafeViewport(1920, 1080);
    expect(280 / safeW).toBeGreaterThan(280 / refSafeW);
  });

  it('round-trips (x=300, y=150, w=280, h=140) on 1920×1080 through hydration', () => {
    const vpW = 1920;
    const vpH = 1080;
    const w = baseWidget({ x: 300, y: 150, w: 280, h: 140 });
    const migrated = migrateWidgetToProportional(w, vpW, vpH);
    const hydrated = hydrateWidgetPixels(migrated, vpW, vpH, 'fill');
    expect(hydrated.x).toBe(300);
    expect(hydrated.y).toBe(150);
    expect(hydrated.w).toBe(280);
    expect(hydrated.h).toBe(140);
  });

  it('fixes pixel-valued xProp/yProp even when wProp/hProp are already valid proportions', () => {
    const vpW = 1920;
    const vpH = 1080;
    const { safeW, safeH } = getSafeViewport(vpW, vpH);
    const w = baseWidget({
      x: 300,
      y: 150,
      w: 400,
      h: 200,
      xProp: 300, // pixel value masquerading as proportion
      yProp: 150, // pixel value masquerading as proportion
      wProp: 0.15, // already a valid proportion
      hProp: 0.18, // already a valid proportion
      // aspectRatio intentionally absent to force full re-migration path
    });
    expect(widgetNeedsProportionalMigration(w)).toBe(true);

    const out = migrateWidgetToProportional(w, vpW, vpH);

    expect(Math.abs(out.xProp as number)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(out.yProp as number)).toBeLessThanOrEqual(1.5);
    expect((out.wProp as number) <= 1.5).toBe(true);
    expect((out.hProp as number) <= 1.5).toBe(true);

    expect(out.xProp).toBeCloseTo((300 - PADDING) / safeW, 6);
    expect(out.yProp).toBeCloseTo((150 - PADDING) / safeH, 6);

    expect(widgetNeedsProportionalMigration(out)).toBe(false);
  });

  it('fixes pixel-valued wProp/hProp even when xProp/yProp are already valid proportions', () => {
    const vpW = 1920;
    const vpH = 1080;
    const { safeW, safeH } = getSafeViewport(vpW, vpH);
    const w = baseWidget({
      x: 100,
      y: 100,
      w: 400,
      h: 300,
      xProp: 0.05, // valid proportion
      yProp: 0.09, // valid proportion
      wProp: 400, // pixel value masquerading as proportion
      hProp: 300, // pixel value masquerading as proportion
    });
    expect(widgetNeedsProportionalMigration(w)).toBe(true);

    const out = migrateWidgetToProportional(w, vpW, vpH);

    expect((out.wProp as number) <= 1.5).toBe(true);
    expect((out.hProp as number) <= 1.5).toBe(true);
    expect(out.wProp).toBeCloseTo(400 / safeW, 6);
    expect(out.hProp).toBeCloseTo(300 / safeH, 6);
    expect(widgetNeedsProportionalMigration(out)).toBe(false);
  });

  it('repairs corrupt negative wProp/hProp instead of early-returning on them', () => {
    const vpW = 1920;
    const vpH = 1080;
    const { safeW, safeH } = getSafeViewport(vpW, vpH);
    const w = baseWidget({
      x: 100,
      y: 100,
      w: 400,
      h: 300,
      xProp: 0.05, // valid proportion
      yProp: 0.09, // valid proportion
      wProp: -400, // corrupt negative pixel value
      hProp: -300, // corrupt negative pixel value
      // aspectRatio absent to force the full re-derivation path
    });
    expect(widgetNeedsProportionalMigration(w)).toBe(true);

    const out = migrateWidgetToProportional(w, vpW, vpH);

    expect((out.wProp as number) > 0).toBe(true);
    expect((out.hProp as number) > 0).toBe(true);
    expect(out.wProp).toBeCloseTo(400 / safeW, 6);
    expect(out.hProp).toBeCloseTo(300 / safeH, 6);
    expect(widgetNeedsProportionalMigration(out)).toBe(false);
  });
});

describe('migrateDashboardWidgets idempotency', () => {
  it('returns the same array reference when no widgets need migration', () => {
    const widgets = [
      baseWidget({
        id: 'a',
        x: 0,
        y: 0,
        w: 0.2,
        h: 0.2,
        xProp: 0.0,
        yProp: 0.0,
        wProp: 0.2,
        hProp: 0.2,
        aspectRatio: 1,
      }),
    ];
    expect(migrateDashboardWidgets(widgets, 1920, 1080)).toBe(widgets);
  });

  it('migrates only widgets that need it; new array returned when something changed', () => {
    const widgets = [
      baseWidget({ id: 'a' }), // legacy
      baseWidget({
        id: 'b',
        x: 0,
        y: 0,
        w: 0.2,
        h: 0.2,
        xProp: 0,
        yProp: 0,
        wProp: 0.2,
        hProp: 0.2,
        aspectRatio: 1,
      }),
    ];
    const out = migrateDashboardWidgets(widgets, 1920, 1080);
    expect(out).not.toBe(widgets);
    expect(out[0].xProp).toBeDefined();
    expect(out[1]).toBe(widgets[1]);
  });

  it('a second migration pass is a no-op (idempotent)', () => {
    const once = migrateDashboardWidgets([baseWidget()], 1920, 1080);
    const hydrated = once.map((w) =>
      hydrateWidgetPixels(w, 1920, 1080, 'fill')
    );
    const twice = migrateDashboardWidgets(hydrated, 1920, 1080);
    expect(twice).toBe(hydrated);
  });
});

describe('hydrateWidgetPixels', () => {
  it('computes pixel x/y/w/h from proportions', () => {
    const widget = baseWidget({
      xProp: 0.1,
      yProp: 0.1,
      wProp: 0.3,
      hProp: 0.3,
      aspectRatio: 1,
    });
    const out = hydrateWidgetPixels(widget, 1920, 1080, 'fill');
    const { safeW, safeH } = getSafeViewport(1920, 1080);
    expect(out.x).toBe(Math.round(PADDING + 0.1 * safeW));
    expect(out.y).toBe(Math.round(PADDING + 0.1 * safeH));
    expect(out.w).toBe(Math.round(0.3 * safeW));
    expect(out.h).toBe(Math.round(0.3 * safeH));
  });

  it('preserves aspect ratio when stretchBehavior is preserve-aspect', () => {
    const widget = baseWidget({
      xProp: 0,
      yProp: 0,
      wProp: 0.5,
      hProp: 0.5,
      aspectRatio: 1,
    });
    const out = hydrateWidgetPixels(widget, 2000, 500, 'preserve-aspect');
    expect(out.w).toBe(out.h);
  });

  it('returns the same widget reference when nothing would change', () => {
    const widget = baseWidget({
      xProp: 0.1,
      yProp: 0.1,
      wProp: 0.3,
      hProp: 0.3,
      aspectRatio: 1,
    });
    const once = hydrateWidgetPixels(widget, 1920, 1080, 'fill');
    const twice = hydrateWidgetPixels(once, 1920, 1080, 'fill');
    expect(twice).toBe(once);
  });

  it('passes through unmigrated widgets unchanged', () => {
    const widget = baseWidget();
    const out = hydrateWidgetPixels(widget, 1920, 1080, 'fill');
    expect(out).toBe(widget);
  });
});
