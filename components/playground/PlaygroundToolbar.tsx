// Brand blue top bar of the Playground page: exit, title, save state, undo, frames, Tell Claude, canvas aids and zoom.
import React from 'react';
import {
  ArrowLeft,
  Frame,
  Grid3x3,
  Magnet,
  Maximize,
  MessageSquarePlus,
  Minus,
  Plus,
  Redo2,
  Ruler,
  Undo2,
} from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import type { Sketch } from '@/types/sketch';
import type { SketchEditor } from './useSketchEditor';
import { addFrame, addWidgetFrame } from './sketchOps';
import { SHELL_LABELS } from './shells';
import { CopyForClaudeButton } from './CopyForClaudeButton';
import { adminSettingsHref } from '@/components/admin/adminSettingsLink';
import { usePlaygroundHost } from './playgroundHost';

interface Props {
  editor: SketchEditor;
  sketch: Sketch;
  /** Smart guides, grid, rulers and zoom at the bar's end; omitted when another bar holds them. */
  canvasAids?: CanvasAidsProps;
  onTellClaude: (kind: 'note' | 'arrow') => void;
  onFrameAdded: (id: string) => void;
}

const iconBtn =
  'relative touch-target-expand inline-flex h-8 w-8 items-center justify-center rounded-md text-white/80 hover:bg-white/15 hover:text-white disabled:opacity-40 disabled:hover:bg-transparent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70 aria-pressed:bg-white aria-pressed:text-brand-blue-dark';

const outlineBtn =
  'whitespace-nowrap rounded-md border border-white/40 text-white hover:bg-white/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70';

const SAVE_LABEL = {
  saved: 'Saved',
  saving: 'Saving',
  error: "Couldn't save",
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
  canvasAids,
  onTellClaude,
  onFrameAdded,
}) => {
  const chatEnd = usePlaygroundHost().toolbarEnd;
  const add = (shell: keyof typeof SHELL_LABELS) => {
    let id = '';
    editor.commit((s) => {
      const r = addFrame(s, shell);
      id = r.frameId;
      return r.sketch;
    });
    if (id) onFrameAdded(id);
  };
  const addWidget = () => {
    let id = '';
    editor.commit((s) => {
      const r = addWidgetFrame(s, 'poll');
      id = r.frameId;
      return r.sketch;
    });
    if (id) onFrameAdded(id);
  };

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 overflow-hidden whitespace-nowrap bg-brand-blue-dark px-3 text-white">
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
          <span className="h-5 w-px bg-white/25" aria-hidden />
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
        className="w-36 shrink-0 2xl:w-64 rounded-md border border-transparent px-2 py-1 bg-transparent text-sm font-semibold text-white placeholder:text-white/60 hover:border-white/30 focus:border-white/60 focus:bg-white/10 focus:outline-hidden"
      />
      <span className="whitespace-nowrap text-xs text-white/75">
        {sketch.status === 'built' ? 'Built' : 'Open'}
      </span>
      <span
        role="status"
        className={`text-xs ${editor.save === 'error' ? 'font-semibold text-red-200' : 'text-white/75'}`}
      >
        {SAVE_LABEL[editor.save]}
      </span>

      <div className="ml-2 flex items-center gap-1">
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

      <div className="ml-2 flex items-center gap-2">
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

      {canvasAids && (
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <CanvasAids {...canvasAids} />
        </div>
      )}
    </header>
  );
};

export interface CanvasAidsProps {
  zoom: number;
  showGrid: boolean;
  showRulers: boolean;
  snapOn: boolean;
  onToggleGrid: () => void;
  onToggleRulers: () => void;
  onToggleSnap: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  /** Drawn on a white bar instead of the brand blue one. */
  light?: boolean;
}

const lightIconBtn =
  'relative touch-target-expand inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary aria-pressed:bg-brand-blue-lighter aria-pressed:text-brand-blue-primary';
const lightOutlineBtn =
  'whitespace-nowrap rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary';

/** Smart guides, grid, rulers and zoom. */
export const CanvasAids: React.FC<CanvasAidsProps> = ({
  zoom,
  showGrid,
  showRulers,
  snapOn,
  onToggleGrid,
  onToggleRulers,
  onToggleSnap,
  onZoomIn,
  onZoomOut,
  onFit,
  light = false,
}) => (
  <>
    <button
      {...tourAttr('playground.snap')}
      type="button"
      className={light ? lightIconBtn : iconBtn}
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
      className={light ? lightIconBtn : iconBtn}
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
      className={light ? lightIconBtn : iconBtn}
      aria-pressed={showRulers}
      onClick={onToggleRulers}
      aria-label="Rulers"
      title="Rulers"
    >
      <Ruler className="h-4 w-4" aria-hidden />
    </button>
    <span
      className={`mx-2 h-5 w-px ${light ? 'bg-slate-200' : 'bg-white/25'}`}
      aria-hidden
    />
    <button
      {...tourAttr('playground.zoom-out')}
      type="button"
      className={light ? lightIconBtn : iconBtn}
      onClick={onZoomOut}
      aria-label="Zoom out"
      title="Zoom out"
    >
      <Minus className="h-4 w-4" aria-hidden />
    </button>
    <span
      className={`w-12 text-center text-xs tabular-nums ${light ? 'text-slate-700' : 'text-white/85'}`}
    >
      {Math.round(zoom * 100)}%
    </span>
    <button
      {...tourAttr('playground.zoom-in')}
      type="button"
      className={light ? lightIconBtn : iconBtn}
      onClick={onZoomIn}
      aria-label="Zoom in"
      title="Zoom in"
    >
      <Plus className="h-4 w-4" aria-hidden />
    </button>
    <button
      {...tourAttr('playground.fit')}
      type="button"
      onClick={onFit}
      aria-label="Fit"
      title="Fit"
      className={`ml-1 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-sm font-semibold ${light ? lightOutlineBtn : outlineBtn}`}
    >
      <Maximize className="h-4 w-4" aria-hidden />
      <span className="hidden lg:inline">Fit</span>
    </button>
  </>
);
