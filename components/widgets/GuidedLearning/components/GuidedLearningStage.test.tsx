import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GuidedLearningPublicStep, GuidedLearningSet } from '@/types';
import { mockStageLayout } from '@/tests/utils/mockStageLayout';
import { GuidedLearningStage } from './GuidedLearningStage';
import type { StageGeometry } from '../types/stage';
import { pointInRegion, regionRect } from '../utils/regionGeometry';
import { rectOverlapArea } from '../utils/calloutPlacement';

const STEPS: GuidedLearningPublicStep[] = [
  {
    id: 'zoom',
    xPct: 40,
    yPct: 60,
    imageIndex: 0,
    interactionType: 'pan-zoom',
    panZoomScale: 2.5,
    showOverlay: 'none',
  },
];

const SET: GuidedLearningSet = {
  id: 'set',
  schemaVersion: 2,
  title: 'Stage',
  imageUrls: ['https://example.com/slide.png'],
  steps: STEPS as GuidedLearningSet['steps'],
  mode: 'structured',
  createdAt: 0,
  updatedAt: 0,
};

function renderStage(
  zoomScale: number,
  extra: Partial<React.ComponentProps<typeof GuidedLearningStage>> = {}
) {
  return render(
    <GuidedLearningStage
      set={SET}
      steps={STEPS}
      imageIndex={0}
      activeStepId="zoom"
      authorMode="structured"
      answeredStepIds={new Set()}
      teacherMode
      zoomScale={zoomScale}
      onPinClick={vi.fn()}
      onAdvance={vi.fn()}
      onDismiss={vi.fn()}
      {...extra}
    />
  );
}

let restore: (() => void) | null = null;
afterEach(() => {
  cleanup();
  restore?.();
  restore = null;
});

function layout() {
  const handle = mockStageLayout({
    container: { w: 800, h: 600 },
    image: { w: 1600, h: 900 },
    origin: { x: 100, y: 50 },
  });
  restore = handle.restore;
  return handle;
}

describe('GuidedLearningStage geometry', () => {
  it.each([1, 2.5])(
    'round-trips clientToImagePct and imagePctToContainerPx at zoom %s',
    (zoom) => {
      const handle = layout();
      let g: StageGeometry | null = null;
      renderStage(zoom, { onGeometry: (next) => (g = next) });
      act(() => handle.fireResize());
      expect(g).not.toBeNull();
      const geometry = g as unknown as StageGeometry;
      expect(geometry.renderedTransform.scale).toBe(zoom);
      expect(geometry.imgOffset.top).toBeCloseTo(12.5);

      for (const p of [
        { xPct: 30, yPct: 70 },
        { xPct: 40, yPct: 60 },
        { xPct: 0, yPct: 100 },
      ]) {
        const px = geometry.imagePctToContainerPx(p);
        const back = geometry.clientToImagePct(100 + px.x, 50 + px.y);
        expect(back.xPct).toBeCloseTo(p.xPct, 6);
        expect(back.yPct).toBeCloseTo(p.yPct, 6);
        const inverse = geometry.containerPxToImagePct(px.x, px.y);
        expect(inverse.xPct).toBeCloseTo(p.xPct, 6);
        expect(inverse.yPct).toBeCloseTo(p.yPct, 6);
      }
      if (zoom > 1) {
        const focus = geometry.imagePctToContainerPx({ xPct: 40, yPct: 60 });
        expect(focus.x).toBeCloseTo(400);
        expect(focus.y).toBeCloseTo(300);
      }
    }
  );

  it('loads a Drive slide at its original size', () => {
    const drive = 'https://lh3.googleusercontent.com/d/abc';
    const { container } = renderStage(1, {
      set: { ...SET, imageUrls: [drive] },
    });
    expect(container.querySelector('[data-gl-stage] img')).toHaveAttribute(
      'src',
      `${drive}=s0`
    );
  });

  it('passes the geometry to renderEditLayer', () => {
    const handle = layout();
    renderStage(1, {
      renderEditLayer: (g) => (
        <div data-testid="edit-layer">
          {g.containerSize.w}x{g.containerSize.h}:
          {Math.round(g.regionFor(STEPS[0]).w)}
        </div>
      ),
    });
    expect(screen.queryByTestId('edit-layer')).toBeNull();
    act(() => handle.fireResize());
    expect(screen.getByTestId('edit-layer').textContent).toBe('800x600:32');
  });

  it('fires onGeometry only after measurement, and again on resize', () => {
    const handle = layout();
    const onGeometry = vi.fn<(g: StageGeometry) => void>();
    renderStage(1, { onGeometry });
    expect(onGeometry).not.toHaveBeenCalled();
    act(() => handle.fireResize());
    expect(onGeometry).toHaveBeenCalledTimes(1);
    expect(onGeometry.mock.calls[0][0].containerSize).toEqual({
      w: 800,
      h: 600,
    });
    act(() => handle.resize({ w: 400, h: 300 }));
    expect(onGeometry).toHaveBeenLastCalledWith(
      expect.objectContaining({ containerSize: { w: 400, h: 300 } })
    );
  });
});

const v3 = (
  steps: GuidedLearningPublicStep[],
  mode: GuidedLearningSet['mode']
) =>
  ({
    ...SET,
    schemaVersion: 3,
    mode,
    steps: steps as GuidedLearningSet['steps'],
  }) as GuidedLearningSet;

function renderV3(
  steps: GuidedLearningPublicStep[],
  opts: {
    mode?: GuidedLearningSet['mode'];
    activeStepId?: string | null;
    onPinClick?: (id: string) => void;
    onGeometry?: (g: StageGeometry) => void;
  } = {}
) {
  const mode = opts.mode ?? 'structured';
  return render(
    <GuidedLearningStage
      set={v3(steps, mode)}
      steps={steps}
      imageIndex={0}
      activeStepId={
        opts.activeStepId === undefined ? steps[0].id : opts.activeStepId
      }
      authorMode={mode}
      answeredStepIds={new Set()}
      teacherMode
      zoomScale={1}
      onPinClick={opts.onPinClick ?? vi.fn()}
      onAdvance={vi.fn()}
      onDismiss={vi.fn()}
      onGeometry={opts.onGeometry}
    />
  );
}

const step = (
  over: Partial<GuidedLearningPublicStep>
): GuidedLearningPublicStep => ({
  id: 'r',
  xPct: 25,
  yPct: 50,
  imageIndex: 0,
  interactionType: 'tooltip',
  label: 'Target',
  text: 'Press **Save**.',
  ...over,
});

const cardRect = () => {
  const el = screen.getByTestId('gl-tooltip-card');
  return {
    x: parseFloat(el.style.left),
    y: parseFloat(el.style.top),
    w: 340,
    h: 96,
  };
};

describe('GuidedLearningStage regions and callouts', () => {
  it('cuts the spotlight to the drawn region instead of the radius circle', () => {
    const handle = layout();
    renderV3([
      step({
        interactionType: 'spotlight',
        spotlightRadius: 40,
        region: { shape: 'rect', wPct: 10, hPct: 20 },
      }),
    ]);
    act(() => handle.fireResize());
    const rim = screen.getByTestId('gl-spotlight-rim');
    expect(rim.tagName.toLowerCase()).toBe('path');
    expect(rim.getAttribute('d')).toBe('M160,255 H240 V345 H160 Z');
  });

  it('labels a spotlight under its region only when no callout carries the label', () => {
    const handle = layout();
    const lit = step({
      interactionType: 'spotlight',
      region: { shape: 'rect', wPct: 10, hPct: 20 },
    });
    const { unmount } = renderV3([{ ...lit, showOverlay: 'tooltip' }]);
    act(() => handle.fireResize());
    expect(screen.getByTestId('gl-tooltip-card')).toHaveTextContent('Target');
    expect(screen.getAllByText('Target')).toHaveLength(1);
    unmount();

    renderV3([{ ...lit, showOverlay: 'none' }]);
    act(() => handle.fireResize());
    expect(screen.getByText('Target')).toHaveAttribute('data-gl-callout', 'r');
  });

  it('keeps the radius circle for a spotlight without a region', () => {
    const handle = layout();
    renderV3([step({ interactionType: 'spotlight', spotlightRadius: 10 })]);
    act(() => handle.fireResize());
    expect(screen.getByTestId('gl-spotlight-rim').tagName.toLowerCase()).toBe(
      'circle'
    );
  });

  it('hit-tests explore zones inside and outside an ellipse and a polygon', () => {
    const handle = layout();
    const onPinClick = vi.fn();
    let g: StageGeometry | null = null;
    const ellipse = step({
      id: 'ellipse',
      xPct: 30,
      yPct: 30,
      region: { shape: 'ellipse', wPct: 20, hPct: 20 },
    });
    const polygon = step({
      id: 'poly',
      xPct: 70,
      yPct: 70,
      region: {
        shape: 'polygon',
        wPct: 20,
        hPct: 20,
        points: [
          { x: 60, y: 60 },
          { x: 80, y: 60 },
          { x: 80, y: 80 },
          { x: 70, y: 66 },
          { x: 60, y: 80 },
        ],
      },
    });
    renderV3([ellipse, polygon], {
      mode: 'explore',
      activeStepId: null,
      onPinClick,
      onGeometry: (next) => (g = next),
    });
    act(() => handle.fireResize());
    const geometry = g as unknown as StageGeometry;

    const e = geometry.regionFor(ellipse);
    const centre = geometry.imagePctToContainerPx({ xPct: 30, yPct: 30 });
    const corner = geometry.imagePctToContainerPx({ xPct: 21, yPct: 21 });
    expect(pointInRegion(centre, e)).toBe(true);
    expect(pointInRegion(corner, e)).toBe(false);

    const p = geometry.regionFor(polygon);
    const inArm = geometry.imagePctToContainerPx({ xPct: 62, yPct: 75 });
    const inNotch = geometry.imagePctToContainerPx({ xPct: 70, yPct: 75 });
    expect(pointInRegion(inArm, p)).toBe(true);
    expect(pointInRegion(inNotch, p)).toBe(false);

    const zones = document.querySelectorAll('[data-gl-region]');
    expect(zones).toHaveLength(2);
    const polyZone = document.querySelector(
      '[data-gl-region="poly"]'
    ) as HTMLElement;
    expect(polyZone.style.clipPath).toContain('polygon(');
    fireEvent.click(polyZone);
    expect(onPinClick).toHaveBeenCalledWith('poly');
  });

  it('makes a hidden hotspot with a region clickable, still without a pin', () => {
    const handle = layout();
    const onPinClick = vi.fn();
    renderV3(
      [
        step({
          id: 'hidden',
          hotspotAlwaysHidden: true,
          region: { shape: 'rect', wPct: 10, hPct: 10 },
        }),
      ],
      { mode: 'explore', activeStepId: null, onPinClick }
    );
    act(() => handle.fireResize());
    expect(screen.getAllByRole('button', { name: 'Target' })).toHaveLength(1);
    fireEvent.click(
      document.querySelector('[data-gl-region="hidden"]') as HTMLElement
    );
    expect(onPinClick).toHaveBeenCalledWith('hidden');
  });

  it.each([
    ['top', 50, 8],
    ['bottom', 50, 92],
    ['left', 6, 50],
    ['right', 94, 50],
  ])('keeps the tooltip off a region at the %s edge', (_edge, x, y) => {
    const handle = layout();
    let g: StageGeometry | null = null;
    const s = step({
      xPct: x,
      yPct: y,
      region: { shape: 'rect', wPct: 12, hPct: 16 },
    });
    renderV3([s], { onGeometry: (next) => (g = next) });
    act(() => handle.fireResize());
    const target = regionRect((g as unknown as StageGeometry).regionFor(s));
    expect(rectOverlapArea(cardRect(), target)).toBe(0);
  });

  it('renders a pinned callout centred on its pin', () => {
    const handle = layout();
    renderV3([
      step({ xPct: 50, yPct: 50, calloutPin: { xPct: 75, yPct: 25 } }),
    ]);
    act(() => handle.fireResize());
    const c = cardRect();
    expect(c.x).toBe(600 - 170);
    expect(c.y).toBe(187.5 - 48);
  });

  it('moves a banner to the bottom when its target sits near the top', () => {
    const handle = layout();
    renderV3([
      step({
        interactionType: 'spotlight',
        showOverlay: 'banner',
        yPct: 10,
        region: { shape: 'rect', wPct: 10, hPct: 10 },
      }),
    ]);
    act(() => handle.fireResize());
    const banner = document.querySelector(
      '[data-gl-callout="r"][data-position]'
    );
    expect(banner?.getAttribute('data-position')).toBe('bottom');
  });

  it('renders rich text in the tooltip', () => {
    const handle = layout();
    renderV3([
      step({ text: 'Open [help](https://example.com) then **Save**' }),
    ]);
    act(() => handle.fireResize());
    const card = screen.getByTestId('gl-tooltip-card');
    expect(card.querySelector('strong')?.textContent).toBe('Save');
    expect(card.querySelector('a')?.getAttribute('href')).toBe(
      'https://example.com'
    );
  });
});

describe('GuidedLearningStage calm motion', () => {
  const zoomTooltip = step({
    id: 'z',
    interactionType: 'pan-zoom',
    panZoomScale: 2.5,
    showOverlay: 'tooltip',
  });

  function renderZoom(motionSpeed?: number) {
    return render(
      <GuidedLearningStage
        set={v3([zoomTooltip], 'structured')}
        steps={[zoomTooltip]}
        imageIndex={0}
        activeStepId="z"
        authorMode="structured"
        answeredStepIds={new Set()}
        teacherMode
        zoomScale={2.5}
        onPinClick={vi.fn()}
        onAdvance={vi.fn()}
        onDismiss={vi.fn()}
        motionSpeed={motionSpeed}
      />
    );
  }

  const calloutLayer = () => screen.getByTestId('gl-callout-layer');
  const panZoomLayer = () => screen.getByTestId('gl-panzoom-layer');

  afterEach(() => {
    vi.useRealTimers();
  });

  it('mounts the callout only after the zoom ends, via the timeout fallback', () => {
    vi.useFakeTimers();
    const handle = layout();
    renderZoom(1);
    act(() => handle.fireResize());
    expect(panZoomLayer().style.transition).toBe(
      'transform 900ms cubic-bezier(0.33, 0, 0.2, 1)'
    );
    expect(calloutLayer()).toHaveAttribute('data-camera', 'moving');
    expect(calloutLayer().style.visibility).toBe('hidden');

    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(calloutLayer()).toHaveAttribute('data-camera', 'moving');

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(calloutLayer()).toHaveAttribute('data-camera', 'settled');
    expect(calloutLayer().style.visibility).toBe('');
    expect(calloutLayer().style.animation).toMatch(/^280ms .*gl-callout-in$/);
    expect(screen.getByTestId('gl-tooltip-card')).toBeInTheDocument();
  });

  it('settles as soon as the zoom transition ends', () => {
    vi.useFakeTimers();
    const handle = layout();
    renderZoom(1);
    act(() => handle.fireResize());
    expect(calloutLayer()).toHaveAttribute('data-camera', 'moving');
    const end = new Event('transitionend', { bubbles: true });
    Object.defineProperty(end, 'propertyName', { value: 'transform' });
    act(() => {
      panZoomLayer().dispatchEvent(end);
    });
    expect(calloutLayer()).toHaveAttribute('data-camera', 'settled');
  });

  it('stretches the zoom and the wait at 0.5x', () => {
    vi.useFakeTimers();
    const handle = layout();
    renderZoom(0.5);
    act(() => handle.fireResize());
    expect(panZoomLayer().style.transition).toBe(
      'transform 1800ms cubic-bezier(0.33, 0, 0.2, 1)'
    );
    act(() => {
      vi.advanceTimersByTime(1800);
    });
    expect(calloutLayer()).toHaveAttribute('data-camera', 'moving');
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(calloutLayer()).toHaveAttribute('data-camera', 'settled');
    expect(calloutLayer().style.animation).toMatch(/^560ms .*gl-callout-in$/);
  });

  it('cuts straight to the callout under reduced motion', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    const handle = layout();
    renderZoom(1);
    act(() => handle.fireResize());
    expect(panZoomLayer().style.transition).toBe('none');
    expect(calloutLayer()).toHaveAttribute('data-camera', 'settled');
    expect(calloutLayer().style.animation).toBe('');
    expect(screen.getByTestId('gl-tooltip-card')).toBeInTheDocument();
  });

  it('keeps today’s motion when player v2 is off', () => {
    const handle = layout();
    renderZoom();
    act(() => handle.fireResize());
    expect(panZoomLayer().style.transition).toBe('transform 0.6s ease-in-out');
    expect(screen.queryByTestId('gl-callout-layer')).toBeNull();
    expect(screen.getByTestId('gl-tooltip-card')).toBeInTheDocument();
  });
});

describe('GuidedLearningStage back-to-back spotlights', () => {
  const spots = [
    step({
      id: 'a',
      interactionType: 'spotlight',
      xPct: 25,
      showOverlay: 'none',
    }),
    step({
      id: 'b',
      interactionType: 'spotlight',
      xPct: 70,
      showOverlay: 'none',
    }),
  ];
  const props = (activeStepId: string) =>
    ({
      set: v3(spots, 'structured'),
      steps: spots,
      imageIndex: 0,
      activeStepId,
      authorMode: 'structured',
      answeredStepIds: new Set<string>(),
      teacherMode: true,
      zoomScale: 1,
      onPinClick: vi.fn(),
      onAdvance: vi.fn(),
      onDismiss: vi.fn(),
      motionSpeed: 1,
    }) as const;

  it('keeps one dim up and glides the cutout to the next spot', () => {
    const handle = layout();
    const view = render(<GuidedLearningStage {...props('a')} />);
    act(() => handle.fireResize());
    const dim = screen.getByTestId('gl-spotlight-dim');
    const before = dim.querySelector('mask circle')?.getAttribute('cx');
    view.rerender(<GuidedLearningStage {...props('b')} />);
    expect(screen.getByTestId('gl-spotlight-dim')).toBe(dim);
    const cutout = dim.querySelector('mask circle') as SVGCircleElement;
    expect(cutout.getAttribute('cx')).not.toBe(before);
    expect(cutout.style.transition).toContain('cx 900ms');
  });

  it('drops the dim when the next step is not a spotlight', () => {
    const handle = layout();
    const view = render(<GuidedLearningStage {...props('a')} />);
    act(() => handle.fireResize());
    const tip = step({ id: 'c' });
    view.rerender(
      <GuidedLearningStage
        {...props('c')}
        set={v3([...spots, tip], 'structured')}
        steps={[...spots, tip]}
      />
    );
    expect(screen.queryByTestId('gl-spotlight-dim')).toBeNull();
  });
});

describe('GuidedLearningStage question steps in the editor', () => {
  it('shows each sorting step its own items', () => {
    const steps: GuidedLearningPublicStep[] = ['first', 'second'].map((id) => ({
      id,
      xPct: 50,
      yPct: 50,
      imageIndex: 0,
      interactionType: 'question',
      question: {
        type: 'sorting',
        text: `${id} question`,
        sortingItems: [`${id} apple`, `${id} pear`],
      },
    }));
    const stage = (activeStepId: string) => (
      <GuidedLearningStage
        set={{ ...SET, steps: steps as GuidedLearningSet['steps'] }}
        steps={steps}
        imageIndex={0}
        activeStepId={activeStepId}
        authorMode="structured"
        answeredStepIds={new Set()}
        teacherMode
        zoomScale={1}
        onPinClick={vi.fn()}
        onAdvance={vi.fn()}
        onDismiss={vi.fn()}
      />
    );
    const { rerender } = render(stage('first'));
    expect(screen.getByText('first apple')).toBeInTheDocument();
    rerender(stage('second'));
    expect(screen.getByText('second apple')).toBeInTheDocument();
    expect(screen.queryByText('first apple')).not.toBeInTheDocument();
  });
});
