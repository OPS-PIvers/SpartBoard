// Brand blue top bar of the Playground page (exit, title, save state, undo, frames, Tell Claude), plus the canvas aids for the format row.
import React from 'react';
import {
  ArrowLeft,
  Eye,
  Frame,
  Grid3x3,
  Magnet,
  Maximize,
  MessageSquarePlus,
  Minus,
  Plus,
  Redo2,
  Ruler,
  Waypoints,
  Undo2,
} from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import type { Sketch } from '@/types/sketch';
import type { SketchEditor } from './useSketchEditor';
import { addFrame, addWidgetFrame } from './sketchOps';
import type { FrameArea } from './framePlacement';
import { SHELL_LABELS } from './shells';
import { CopyForClaudeButton } from './CopyForClaudeButton';
import { adminSettingsHref } from '@/components/admin/adminSettingsLink';
import { usePlaygroundHost } from './playgroundHost';

interface Props {
  editor: SketchEditor;
  sketch: Sketch;
  onTellClaude: (kind: 'note' | 'arrow') => void;
  onFrameAdded: (id: string) => void;
  /** The canvas area on screen, so a new Frame lands in view. */
  frameArea: () => FrameArea | null;
}

const iconBtn =
  'relative touch-target-expand inline-flex h-8 w-8 items-center justify-center rounded-md text-white/80 hover:bg-white/15 hover:text-white disabled:opacity-40 disabled:hover:bg-transparent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70 aria-pressed:bg-white aria-pressed:text-brand-blue-dark';

const outlineBtn =
  'whitespace-nowrap rounded-md border border-white/40 text-white hover:bg-white/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70';

const SAVE_LABEL = {
  saved: 'Saved',
  saving: 'Saving',
  error: "Couldn't save",
  'too-big': 'This sketch is too big to save. Remove some content.',
  refused: "This sketch can't be saved right now. Your changes are still here.",
  newer:
    "This sketch can't be saved. Reload the page to get the newest version.",
} as const;

/** Saves, then closes this tab to reveal Admin Settings behind it, or opens it here when the tab can't close. */
const leaveToAdminSettings = async (editor: SketchEditor) => {
  if (!(await editor.saveNow())) return;
  window.close();
  setTimeout(
    () => window.location.assign(adminSettingsHref('playground')),
    300
  );
};

export const PlaygroundToolbar: React.FC<Props> = ({
  editor,
  sketch,
  onTellClaude,
  onFrameAdded,
  frameArea,
}) => {
  const chatEnd = usePlaygroundHost().toolbarEnd;
  const add = (shell: keyof typeof SHELL_LABELS) => {
    let id = '';
    const area = frameArea();
    editor.commit((s) => {
      const r = addFrame(s, shell, undefined, area);
      id = r.frameId;
      return r.sketch;
    });
    if (id) onFrameAdded(id);
  };
  const addWidget = () => {
    let id = '';
    const area = frameArea();
    editor.commit((s) => {
      const r = addWidgetFrame(s, 'poll', area);
      id = r.frameId;
      return r.sketch;
    });
    if (id) onFrameAdded(id);
  };

  return (
    <header className="flex h-12 shrink-0 items-center gap-1.5 overflow-hidden whitespace-nowrap bg-brand-blue-dark px-2 text-white sm:gap-2 sm:px-3">
      {!chatEnd && (
        <>
          <a
            {...tourAttr('playground.exit')}
            href={adminSettingsHref('playground')}
            onClick={(e) => {
              if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey)
                return;
              e.preventDefault();
              void leaveToAdminSettings(editor);
            }}
            aria-label="Back to Admin Settings"
            title="Back to Admin Settings"
            className="relative touch-target-expand inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-semibold text-white hover:bg-white/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            <span className="hidden xl:inline">Admin Settings</span>
          </a>
          <span className="hidden h-5 w-px bg-white/25 sm:block" aria-hidden />
        </>
      )}
      <input
        {...tourAttr('playground.title')}
        aria-label="Sketch name"
        key={sketch.title}
        defaultValue={sketch.title}
        onBlur={(e) => {
          const title = e.target.value.trim();
          if (title && title !== sketch.title)
            editor.commit((s) => ({ ...s, title }));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        className="min-w-0 flex-1 sm:w-36 sm:flex-none sm:shrink-0 2xl:w-64 rounded-md border border-transparent px-2 py-1 bg-transparent text-sm font-semibold text-white placeholder:text-white/60 hover:border-white/30 focus:border-white/60 focus:bg-white/10 focus:outline-hidden"
      />
      <span className="hidden whitespace-nowrap text-xs text-white/75 sm:inline">
        {sketch.status === 'built' ? 'Built' : 'Open'}
      </span>
      <span
        role="status"
        className={`text-xs ${editor.save !== 'saved' && editor.save !== 'saving' ? 'font-semibold text-red-200' : 'hidden text-white/75 sm:inline'}`}
      >
        {SAVE_LABEL[editor.save]}
      </span>

      <div className="flex shrink-0 items-center gap-1 sm:ml-2">
        <button
          {...tourAttr('playground.undo')}
          type="button"
          className={iconBtn}
          onClick={editor.undo}
          disabled={!editor.canUndo}
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
        >
          <Undo2 className="h-4 w-4" aria-hidden />
        </button>
        <button
          {...tourAttr('playground.redo')}
          type="button"
          className={iconBtn}
          onClick={editor.redo}
          disabled={!editor.canRedo}
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z)"
        >
          <Redo2 className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:ml-2 sm:gap-2">
        <OverflowMenu
          ariaLabel="Add frame"
          triggerAnchor={tourAttr('playground.add-frame')}
          triggerTitle="Add frame"
          triggerClassName={outlineBtn}
          triggerContent={
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 text-sm font-semibold">
              <Frame className="h-4 w-4" aria-hidden />
              <span className="hidden xl:inline">Add frame</span>
            </span>
          }
          items={[
            ...(Object.keys(SHELL_LABELS) as (keyof typeof SHELL_LABELS)[]).map(
              (shell) => ({
                id: shell,
                label: SHELL_LABELS[shell],
                onClick: () => add(shell),
              })
            ),
            { id: 'widget', label: 'Working widget', onClick: addWidget },
          ]}
        />
        <OverflowMenu
          ariaLabel="Tell Claude"
          triggerAnchor={tourAttr('playground.tell-claude')}
          triggerTitle="Tell Claude"
          triggerClassName="rounded-md bg-amber-100 text-amber-900 hover:bg-amber-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70"
          triggerContent={
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 text-sm font-semibold">
              <MessageSquarePlus className="h-4 w-4" aria-hidden />
              <span className="hidden xl:inline">Tell Claude</span>
            </span>
          }
          items={[
            { id: 'note', label: 'Note', onClick: () => onTellClaude('note') },
            {
              id: 'arrow',
              label: 'Arrow',
              onClick: () => onTellClaude('arrow'),
            },
          ]}
        />
        {chatEnd ?? (
          <CopyForClaudeButton
            sketch={sketch}
            className={outlineBtn}
            labelClassName="hidden xl:inline"
          />
        )}
      </div>
    </header>
  );
};

const MOD =
  typeof navigator !== 'undefined' && /Mac|iP(hone|ad)/.test(navigator.platform)
    ? '⌘'
    : 'Ctrl';

export interface CanvasAidsProps {
  zoom: number;
  showGrid: boolean;
  showRulers: boolean;
  showLinks: boolean;
  snapOn: boolean;
  onToggleGrid: () => void;
  onToggleRulers: () => void;
  onToggleLinks: () => void;
  onToggleSnap: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomTo: (zoom: number) => void;
  /** Missing when nothing is selected. */
  onZoomToSelection?: () => void;
  onFit: () => void;
  /** Phone width: the four switches fold into one View menu. */
  compact?: boolean;
}

const lightIconBtn =
  'relative touch-target-expand inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary aria-pressed:bg-brand-blue-lighter aria-pressed:text-brand-blue-primary';
const lightOutlineBtn =
  'whitespace-nowrap rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary';

type ViewSwitchesProps = Pick<
  CanvasAidsProps,
  | 'showGrid'
  | 'showRulers'
  | 'showLinks'
  | 'snapOn'
  | 'onToggleGrid'
  | 'onToggleRulers'
  | 'onToggleLinks'
  | 'onToggleSnap'
>;

/** Smart guides, grid, rulers and connectors as four switches. */
const ViewSwitches: React.FC<ViewSwitchesProps> = ({
  showGrid,
  showRulers,
  showLinks,
  snapOn,
  onToggleGrid,
  onToggleRulers,
  onToggleLinks,
  onToggleSnap,
}) => (
  <>
    <button
      {...tourAttr('playground.snap')}
      type="button"
      className={lightIconBtn}
      aria-pressed={snapOn}
      onClick={onToggleSnap}
      aria-label="Smart guides"
      title="Smart guides"
    >
      <Magnet className="h-4 w-4" aria-hidden />
    </button>
    <button
      {...tourAttr('playground.grid')}
      type="button"
      className={lightIconBtn}
      aria-pressed={showGrid}
      onClick={onToggleGrid}
      aria-label="Grid"
      title="Grid"
    >
      <Grid3x3 className="h-4 w-4" aria-hidden />
    </button>
    <button
      {...tourAttr('playground.rulers')}
      type="button"
      className={lightIconBtn}
      aria-pressed={showRulers}
      onClick={onToggleRulers}
      aria-label="Rulers"
      title="Rulers"
    >
      <Ruler className="h-4 w-4" aria-hidden />
    </button>
    <button
      {...tourAttr('playground.connectors')}
      type="button"
      className={lightIconBtn}
      aria-pressed={showLinks}
      onClick={onToggleLinks}
      aria-label="Connectors"
      title="Connectors"
    >
      <Waypoints className="h-4 w-4" aria-hidden />
    </button>
  </>
);

/** Smart guides, grid, rulers, connectors and zoom, at the end of the white format row. */
export const CanvasAids: React.FC<CanvasAidsProps> = ({
  zoom,
  showGrid,
  showRulers,
  showLinks,
  snapOn,
  onToggleGrid,
  onToggleRulers,
  onToggleLinks,
  onToggleSnap,
  onZoomIn,
  onZoomOut,
  onZoomTo,
  onZoomToSelection,
  onFit,
  compact = false,
}) => (
  <>
    {compact ? (
      <OverflowMenu
        ariaLabel="View"
        triggerAnchor={tourAttr('playground.view-menu')}
        triggerTitle="View"
        triggerIcon={Eye}
        triggerClassName={lightIconBtn}
        items={[
          {
            id: 'snap',
            label: 'Smart guides',
            checked: snapOn,
            keepOpen: true,
            onClick: onToggleSnap,
          },
          {
            id: 'grid',
            label: 'Grid',
            checked: showGrid,
            keepOpen: true,
            onClick: onToggleGrid,
          },
          {
            id: 'rulers',
            label: 'Rulers',
            checked: showRulers,
            keepOpen: true,
            onClick: onToggleRulers,
          },
          {
            id: 'connectors',
            label: 'Connectors',
            checked: showLinks,
            keepOpen: true,
            onClick: onToggleLinks,
          },
        ]}
      />
    ) : (
      <ViewSwitches
        showGrid={showGrid}
        showRulers={showRulers}
        showLinks={showLinks}
        snapOn={snapOn}
        onToggleGrid={onToggleGrid}
        onToggleRulers={onToggleRulers}
        onToggleLinks={onToggleLinks}
        onToggleSnap={onToggleSnap}
      />
    )}
    <span className={`mx-2 h-5 w-px bg-slate-200`} aria-hidden />
    {!compact && (
      <button
        {...tourAttr('playground.zoom-out')}
        type="button"
        className={lightIconBtn}
        onClick={onZoomOut}
        aria-label="Zoom out"
        title="Zoom out"
      >
        <Minus className="h-4 w-4" aria-hidden />
      </button>
    )}
    <OverflowMenu
      ariaLabel="Zoom"
      triggerAnchor={tourAttr('playground.zoom-menu')}
      triggerTitle="Zoom"
      triggerClassName="rounded-md text-slate-700 hover:bg-slate-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
      triggerContent={
        <span className="inline-block w-12 py-1.5 text-center text-xs tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
      }
      items={[
        { id: 'in', label: 'Zoom in', hint: `${MOD} +`, onClick: onZoomIn },
        { id: 'out', label: 'Zoom out', hint: `${MOD} −`, onClick: onZoomOut },
        { id: 'fit', label: 'Zoom to fit', hint: 'Shift 1', onClick: onFit },
        {
          id: 'selection',
          label: 'Zoom to selection',
          hint: 'Shift 2',
          disabled: !onZoomToSelection,
          onClick: () => onZoomToSelection?.(),
        },
        { id: '50', label: '50%', onClick: () => onZoomTo(0.5) },
        {
          id: '100',
          label: '100%',
          hint: `${MOD} 0`,
          onClick: () => onZoomTo(1),
        },
        { id: '200', label: '200%', onClick: () => onZoomTo(2) },
      ]}
    />
    {!compact && (
      <button
        {...tourAttr('playground.zoom-in')}
        type="button"
        className={lightIconBtn}
        onClick={onZoomIn}
        aria-label="Zoom in"
        title="Zoom in"
      >
        <Plus className="h-4 w-4" aria-hidden />
      </button>
    )}
    <button
      {...tourAttr('playground.fit')}
      type="button"
      onClick={onFit}
      aria-label="Fit"
      title="Fit"
      className={`ml-1 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-sm font-semibold ${lightOutlineBtn}`}
    >
      <Maximize className="h-4 w-4" aria-hidden />
      <span className="hidden lg:inline">Fit</span>
    </button>
  </>
);
