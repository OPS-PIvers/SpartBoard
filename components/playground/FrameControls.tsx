// A selected Frame's controls: a format row (widget, fill, size) and the bar on the canvas above it (view, pack, chosen, actions).
import { Button } from '@/components/common/Button';
import React, { useEffect, useState } from 'react';
import {
  AppWindow,
  CopyPlus,
  ImageDown,
  PanelTop,
  RotateCcw,
  SlidersHorizontal,
  Star,
  Trash2,
} from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { BG_TOKENS } from '@/config/playgroundTokens';
import type {
  AssignmentView,
  ShellKind,
  Sketch,
  SketchFixture,
  SketchFrame,
} from '@/types/sketch';
import type { WidgetType } from '@/types';
import { TOOLS } from '@/config/tools';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import {
  duplicateFrame,
  frameShell,
  piecesFingerprint,
  presetSize,
  resizeFrame,
  restoreLiveWidget,
  setFrameFill,
  setWidgetOptions,
  setWidgetWindow,
  updateFrame,
  frameShownSize,
  widgetPresetSize,
  widgetWindowSize,
  type SizePreset,
} from './sketchOps';
import { ASSIGNMENT_VIEW_LABELS, SHELL_LABELS } from './shells';
import { ColorPicker } from './ColorPicker';
import { CopyImageMenu } from './CopyImageMenu';
import { FramePackToggle } from './FramePackToggle';
import { frameFlagsKey, useFrameFlags } from './frameFlags';
import { usePlaygroundHost } from './playgroundHost';
import { ChecklistSelect } from '@/components/common/ChecklistSelect';
import { FEATURE_DEFAULTS } from '@/config/featureDefaults';
import {
  WIDGET_VIEW_DEFAULT,
  pickableViews,
} from './workingWidget/widgetViews';

type Commit = (fn: (s: Sketch) => Sketch) => void;

const WIDGET_OPTIONS = [...TOOLS]
  .filter((t) => t.type in WIDGET_DEFAULTS)
  .sort((a, b) => a.label.localeCompare(b.label));

const FIXTURE_LABELS: Record<SketchFixture, string> = {
  empty: 'Empty',
  typical: 'Typical',
  stress: 'Stress',
};

const selectClass =
  'h-8 shrink-0 rounded-md border border-slate-300 bg-white pl-2 pr-7 text-sm text-slate-900 hover:border-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40';
const numberClass =
  'h-8 w-16 shrink-0 rounded-md border border-slate-300 bg-white px-2 text-sm tabular-nums text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40';
const toggleClass =
  'relative touch-target-expand inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 aria-pressed:bg-brand-blue-lighter aria-pressed:text-brand-blue-primary';
const smallLabel = 'shrink-0 text-xs font-semibold text-slate-500';

const Divider = () => (
  <span className="h-6 w-px shrink-0 bg-slate-200" aria-hidden />
);

const unpackedWidget = (frame: SketchFrame) =>
  frame.content.kind === 'widget' && !frame.content.unpack
    ? frame.content
    : null;

/** A number that applies on Enter or blur. */
const SizeField: React.FC<{
  label: string;
  value: number;
  field: 'w' | 'h';
  onCommit: (n: number) => void;
}> = ({ label, value, field, onCommit }) => (
  <label className="flex shrink-0 items-center gap-1">
    <span className={smallLabel}>{label}</span>
    <input
      {...tourFieldAttr('playground.frame-size', 'playground', field)}
      key={value}
      type="number"
      min={80}
      defaultValue={Math.round(value)}
      onBlur={(e) => {
        const n = Number(e.target.value);
        if (Number.isFinite(n) && n !== Math.round(value))
          onCommit(Math.max(80, n));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      className={numberClass}
    />
  </label>
);

/** Turns the previews the widget checks on or off for this Frame only. */
const FramePreviewsSelect: React.FC<{
  frame: SketchFrame;
  commit: Commit;
}> = ({ frame, commit }) => {
  const asked = useFrameFlags(frameFlagsKey(frame));
  const { graduatedPreviews } = usePlaygroundHost();
  const [graduated, setGraduated] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  useEffect(() => {
    let live = true;
    void graduatedPreviews?.().then((ids) => {
      if (live) setGraduated(ids);
    });
    return () => {
      live = false;
    };
  }, [graduatedPreviews]);
  const own = frame.content.kind === 'widget' ? frame.content.flags : undefined;
  const flags: Record<string, boolean> = own ?? {};
  // Only what the Previews tab in Admin Settings lists.
  const isOn = (f: (typeof asked)[number]) => flags[f.id] ?? f.base;
  const rows = asked
    .filter(
      (f) => FEATURE_DEFAULTS[f.id].stage === 'preview' && !graduated.has(f.id)
    )
    .sort((a, b) =>
      FEATURE_DEFAULTS[a.id].label.localeCompare(FEATURE_DEFAULTS[b.id].label)
    );
  const changed = rows.filter(
    (f) => flags[f.id] !== undefined && flags[f.id] !== f.base
  ).length;
  return (
    <ChecklistSelect
      label="Previews"
      anchor={tourAttr('playground.frame-previews')}
      options={rows.map((f) => ({
        id: f.id,
        label: FEATURE_DEFAULTS[f.id].label,
      }))}
      selected={rows.filter(isOn).map((f) => f.id)}
      onToggle={(id, checked) => {
        const base = asked.find((f) => f.id === id)?.base;
        const next = { ...flags };
        if (checked === base) delete next[id];
        else next[id] = checked;
        commit((s) => setWidgetOptions(s, frame.id, { flags: next }));
      }}
      summary={changed ? `Previews (${changed} changed)` : 'Previews'}
      emptyText="Previews"
      noMatchesText="No previews found"
      searchPlaceholder="Search previews"
      title="Turn previews on or off in this frame"
      triggerClassName={`${selectClass.replace('pr-7', 'pr-2')} flex items-center gap-1`}
    />
  );
};

/** Widget, sample data, window parts, fill and size, in one row that never wraps. */
export const FrameFormatControls: React.FC<{
  sketch: Sketch;
  frame: SketchFrame;
  commit: Commit;
}> = ({ sketch, frame, commit }) => {
  const widget = unpackedWidget(frame);
  const unpack = frame.content.kind === 'widget' ? frame.content.unpack : null;
  const edited =
    !!unpack &&
    (unpack.state === 'locked' ||
      piecesFingerprint(sketch.pieces.filter((p) => p.frameId === frame.id)) !==
        unpack.fingerprint);
  const shell = frameShell(frame);
  const win = frameShownSize(frame);
  const resize = (w: number, h: number) =>
    commit((s) =>
      widget
        ? setWidgetWindow(s, frame.id, { w, h })
        : resizeFrame(s, frame.id, { x: frame.x, y: frame.y, w, h }, true)
    );
  const wordClass = 'hidden 2xl:inline';
  const partToggle = (
    anchor: ReturnType<typeof tourAttr>,
    label: string,
    Icon: React.ComponentType<{ className?: string }>,
    on: boolean,
    onClick: () => void
  ) => (
    <button
      {...anchor}
      type="button"
      aria-pressed={on}
      onClick={onClick}
      title={label}
      className={toggleClass}
    >
      <Icon className="h-4 w-4" aria-hidden />
      <span className={wordClass}>{label}</span>
    </button>
  );

  return (
    <>
      {widget && (
        <>
          <select
            {...tourAttr('playground.frame-widget')}
            aria-label="Widget"
            title="Widget"
            value={widget.widgetType}
            onChange={(e) =>
              commit((s) =>
                updateFrame(s, frame.id, {
                  // A new widget keeps the window and Toolbar but starts on its own face.
                  content: {
                    kind: 'widget',
                    widgetType: e.target.value as WidgetType,
                    fixture: widget.fixture,
                    windowW: widgetWindowSize(frame).w,
                    windowH: widgetWindowSize(frame).h,
                    ...(widget.toolbar ? { toolbar: true } : {}),
                  },
                })
              )
            }
            className={`${selectClass} max-w-40`}
          >
            {WIDGET_OPTIONS.map((t) => (
              <option key={t.type} value={t.type}>
                {t.label}
              </option>
            ))}
          </select>
          <label className="flex shrink-0 items-center gap-1.5">
            <span className={smallLabel}>Data</span>
            <select
              {...tourAttr('playground.frame-fixture')}
              value={widget.fixture}
              onChange={(e) =>
                commit((s) =>
                  setWidgetOptions(s, frame.id, {
                    fixture: e.target.value as SketchFixture,
                  })
                )
              }
              className={selectClass}
            >
              {(Object.keys(FIXTURE_LABELS) as SketchFixture[]).map((k) => (
                <option key={k} value={k}>
                  {FIXTURE_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <FramePreviewsSelect frame={frame} commit={commit} />
          <div className="flex shrink-0 items-center gap-0.5">
            {partToggle(
              tourAttr('playground.frame-window'),
              'Window',
              AppWindow,
              frame.showChrome,
              () =>
                commit((s) =>
                  setWidgetOptions(s, frame.id, {
                    showChrome: !frame.showChrome,
                  })
                )
            )}
            {partToggle(
              tourAttr('playground.frame-settings'),
              'Settings',
              SlidersHorizontal,
              frame.showSettings,
              () =>
                commit((s) =>
                  setWidgetOptions(s, frame.id, {
                    showSettings: !frame.showSettings,
                  })
                )
            )}
            {partToggle(
              tourAttr('playground.frame-toolbar'),
              'Toolbar',
              PanelTop,
              widget.toolbar === true,
              () =>
                commit((s) =>
                  setWidgetOptions(s, frame.id, {
                    showToolbar: widget.toolbar !== true,
                  })
                )
            )}
          </div>
          <Divider />
        </>
      )}
      {edited && (
        <>
          <Button
            {...tourAttr('playground.frame-reset')}
            type="button"
            title="Reset to live widget. Your edits will be removed."
            aria-label="Reset to live widget"
            onClick={() => commit((s) => restoreLiveWidget(s, frame.id))}
            variant="quiet"
            textCase="sentence"
            className="relative touch-target-expand h-8 shrink-0 aria-pressed:bg-brand-blue-lighter aria-pressed:text-brand-blue-primary"
          >
            <RotateCcw className="h-4 w-4" aria-hidden />
            <span className={wordClass}>Reset to live widget</span>
          </Button>
          <Divider />
        </>
      )}
      <div className="flex shrink-0 items-center gap-1.5">
        <span className={`${smallLabel} hidden xl:inline`}>
          {widget ? 'Window color' : 'Fill'}
        </span>
        <ColorPicker
          bare
          label={widget ? 'Window color' : 'Fill'}
          options={BG_TOKENS}
          value={frame.fill}
          onChange={(v) => commit((s) => setFrameFill(s, frame.id, v))}
          anchor={tourAttr('playground.frame-color')}
        />
      </div>
      <Divider />
      <div
        className="flex shrink-0 items-center gap-1.5"
        title={`Designed at ${frame.sizesDesignedAt.map((z) => `${z.w} × ${z.h}`).join(', ')}`}
      >
        <select
          {...tourAttr('playground.frame-preset')}
          aria-label="Size"
          value=""
          onChange={(e) => {
            const preset = e.target.value as SizePreset;
            const size = widget
              ? widgetPresetSize(widget.widgetType, preset)
              : presetSize(shell, preset);
            resize(size.w, size.h);
          }}
          className={selectClass}
        >
          <option value="" disabled>
            Size
          </option>
          <option value="default">Default</option>
          <option value="small">Small</option>
          <option value="large">Large</option>
          <option value="projector">Projector</option>
        </select>
        <SizeField
          label="W"
          field="w"
          value={win.w}
          onCommit={(w) => resize(w, win.h)}
        />
        <SizeField
          label="H"
          field="h"
          value={win.h}
          onCommit={(h) => resize(win.w, h)}
        />
      </div>
    </>
  );
};

/** A white bar that floats over the canvas above the selected Frame. */
const floatingRowClass =
  'flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-1.5 shadow-sm';

const canvasSelect =
  'h-7 [field-sizing:content] rounded-md border border-slate-300 bg-white pl-2 pr-7 text-xs font-semibold text-slate-800 hover:border-slate-400 focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40';
const canvasIcon =
  'relative touch-target-expand inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary';

/** What the Frame shows: its Shell (and an assignment's view) or a widget's view. */
const FrameViewSelect: React.FC<{ frame: SketchFrame; commit: Commit }> = ({
  frame,
  commit,
}) => {
  if (frame.content.kind === 'widget') {
    const widget = unpackedWidget(frame);
    const views = widget ? pickableViews(widget.widgetType, widget.view) : [];
    if (!widget || views.length === 0) return null;
    return (
      <select
        {...tourAttr('playground.frame-widget-view')}
        aria-label="View"
        value={widget.view ?? WIDGET_VIEW_DEFAULT}
        onChange={(e) =>
          commit((s) =>
            setWidgetOptions(s, frame.id, {
              view:
                e.target.value === WIDGET_VIEW_DEFAULT ? null : e.target.value,
            })
          )
        }
        className={canvasSelect}
      >
        <option value={WIDGET_VIEW_DEFAULT}>Widget</option>
        {views.map((v) => (
          <option key={v.id} value={v.id}>
            {v.label}
          </option>
        ))}
      </select>
    );
  }
  if (frame.content.kind !== 'shell') return null;
  const shell = frame.content.shell;
  const view = frame.content.assignmentView;
  const packedFlag: { packed?: true } = frame.content.packed
    ? { packed: true }
    : {};
  return (
    <>
      <select
        {...tourAttr('playground.frame-shell')}
        aria-label="Shell"
        value={shell}
        onChange={(e) => {
          const next = e.target.value as ShellKind;
          commit((s) =>
            updateFrame(s, frame.id, {
              content:
                next === 'assignment'
                  ? {
                      kind: 'shell',
                      shell: next,
                      assignmentView: view ?? 'monitor',
                      ...packedFlag,
                    }
                  : { kind: 'shell', shell: next, ...packedFlag },
            })
          );
        }}
        className={canvasSelect}
      >
        {(Object.keys(SHELL_LABELS) as ShellKind[]).map((k) => (
          <option key={k} value={k}>
            {SHELL_LABELS[k]}
          </option>
        ))}
      </select>
      {shell === 'assignment' && (
        <select
          {...tourAttr('playground.frame-view')}
          aria-label="View"
          value={view ?? 'monitor'}
          onChange={(e) =>
            commit((s) =>
              updateFrame(s, frame.id, {
                content: {
                  kind: 'shell',
                  shell: 'assignment',
                  assignmentView: e.target.value as AssignmentView,
                  ...packedFlag,
                },
              })
            )
          }
          className={canvasSelect}
        >
          {(Object.keys(ASSIGNMENT_VIEW_LABELS) as AssignmentView[]).map(
            (k) => (
              <option key={k} value={k}>
                {ASSIGNMENT_VIEW_LABELS[k]}
              </option>
            )
          )}
        </select>
      )}
    </>
  );
};

/** Floats above the selected Frame's name: view, Preview/Edit, chosen, then Duplicate, Copy image and Delete. */
export const FrameCanvasBar: React.FC<{
  sketch: Sketch;
  frame: SketchFrame;
  commit: Commit;
  onDuplicated: (id: string) => void;
  onDelete: () => void;
  /** The Frame is showing its live widget. */
  live?: boolean;
}> = ({ sketch, frame, commit, onDuplicated, onDelete, live }) => {
  const chosen = sketch.chosenFrameId === frame.id;
  return (
    <div className={floatingRowClass}>
      <FrameViewSelect frame={frame} commit={commit} />
      <FramePackToggle frame={frame} commit={commit} compact live={live} />
      <button
        {...tourAttr('playground.frame-chosen')}
        type="button"
        aria-pressed={chosen}
        aria-label={chosen ? 'Chosen frame' : 'Mark as chosen'}
        title={chosen ? 'Chosen frame' : 'Mark as chosen'}
        onClick={() =>
          commit((s) => {
            if (!chosen) return { ...s, chosenFrameId: frame.id };
            const { chosenFrameId: _was, ...rest } = s;
            return rest;
          })
        }
        className={canvasIcon}
      >
        <Star
          className={`h-4 w-4 ${chosen ? 'fill-amber-400 text-amber-500' : ''}`}
          aria-hidden
        />
      </button>
      <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden />
      <button
        {...tourAttr('playground.frame-duplicate')}
        type="button"
        aria-label="Duplicate"
        title="Duplicate"
        className={canvasIcon}
        onClick={() => {
          let id = '';
          commit((s) => {
            const r = duplicateFrame(s, frame.id);
            id = r.frameId;
            return r.sketch;
          });
          if (id) onDuplicated(id);
        }}
      >
        <CopyPlus className="h-4 w-4" aria-hidden />
      </button>
      <CopyImageMenu
        sketch={sketch}
        frame={frame}
        icon={ImageDown}
        className={canvasIcon}
        anchor={tourAttr('playground.frame-copy-image')}
        options={{ dropShadow: true }}
        getElement={() =>
          document.querySelector<HTMLElement>(
            `[data-frame-body="${CSS.escape(frame.id)}"]`
          )
        }
      />
      <button
        {...tourAttr('playground.frame-delete')}
        type="button"
        aria-label="Delete"
        title="Delete"
        className={`${canvasIcon} text-red-600 hover:text-red-700`}
        onClick={onDelete}
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
};
