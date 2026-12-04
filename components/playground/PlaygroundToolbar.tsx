// Top bar of the Playground page: title, save state, undo, frames, Tell Claude, canvas aids and zoom.
import React from 'react';
import {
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

interface Props {
  editor: SketchEditor;
  sketch: Sketch;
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
  onTellClaude: (kind: 'note' | 'arrow') => void;
  onFrameAdded: (id: string) => void;
}

const iconBtn =
  'relative touch-target-expand inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-40 aria-pressed:bg-brand-blue-lighter aria-pressed:text-brand-blue-primary';

const SAVE_LABEL = {
  saved: 'Saved',
  saving: 'Saving',
  error: "Couldn't save",
} as const;

export const PlaygroundToolbar: React.FC<Props> = ({
  editor,
  sketch,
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
  onTellClaude,
  onFrameAdded,
}) => {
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
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3">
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
        className="min-w-0 w-64 rounded-md border border-transparent px-2 py-1 text-sm font-semibold text-slate-900 hover:border-slate-200 focus:border-slate-300 focus:outline-hidden"
      />
      <span className="text-xs text-slate-500">
        {sketch.status === 'built' ? 'Built' : 'Open'}
      </span>
      <span
        role="status"
        className={`text-xs ${editor.save === 'error' ? 'text-red-600' : 'text-slate-500'}`}
      >
        {SAVE_LABEL[editor.save]}
      </span>

      <div className="ml-4 flex items-center gap-1">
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
          triggerClassName="rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50"
          triggerContent={
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-sm font-semibold">
              <Frame className="h-4 w-4" aria-hidden />
              Add frame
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
          triggerClassName="rounded-md bg-amber-100 text-amber-900 hover:bg-amber-200"
          triggerContent={
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-sm font-semibold">
              <MessageSquarePlus className="h-4 w-4" aria-hidden />
              Tell Claude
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
        <CopyForClaudeButton sketch={sketch} />
      </div>

      <div className="ml-auto flex items-center gap-1">
        <button
          {...tourAttr('playground.snap')}
          type="button"
          className={iconBtn}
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
          className={iconBtn}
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
          className={iconBtn}
          aria-pressed={showRulers}
          onClick={onToggleRulers}
          aria-label="Rulers"
          title="Rulers"
        >
          <Ruler className="h-4 w-4" aria-hidden />
        </button>
        <span className="mx-2 h-5 w-px bg-slate-200" aria-hidden />
        <button
          {...tourAttr('playground.zoom-out')}
          type="button"
          className={iconBtn}
          onClick={onZoomOut}
          aria-label="Zoom out"
          title="Zoom out"
        >
          <Minus className="h-4 w-4" aria-hidden />
        </button>
        <span className="w-12 text-center text-xs tabular-nums text-slate-600">
          {Math.round(zoom * 100)}%
        </span>
        <button
          {...tourAttr('playground.zoom-in')}
          type="button"
          className={iconBtn}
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
          className="ml-1 inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Maximize className="h-4 w-4" aria-hidden />
          Fit
        </button>
      </div>
    </header>
  );
};
