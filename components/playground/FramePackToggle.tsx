// Preview/Edit (packed/unpacked) on a working widget's Frame (S3) or a Shell Frame's live preview, in the inspector and above the Frame on the canvas.
import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Sketch, SketchFrame } from '@/types/sketch';
import { tourAttr } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { logError } from '@/utils/logError';
import {
  packFrame,
  reopenUnpacked,
  setShellPacked,
  unpackInPlace,
} from './sketchOps';
import { frameWidgetDocument, unpackFrame } from './unpackFrame';
import { usePlaygroundHost } from './playgroundHost';

type Mode = 'packed' | 'unpacked';

// One unpack at a time per Frame, across the canvas and inspector toggles.
const unpacking = new Set<string>();

const sameWidget = (a: SketchFrame, b: SketchFrame): boolean =>
  a.content.kind === 'widget' &&
  b.content.kind === 'widget' &&
  a.content.unpack?.fingerprint === b.content.unpack?.fingerprint &&
  a.content.unpack?.state === b.content.unpack?.state &&
  a.content.widgetType === b.content.widgetType &&
  a.content.fixture === b.content.fixture &&
  a.content.windowW === b.content.windowW &&
  a.content.windowH === b.content.windowH &&
  a.content.view === b.content.view &&
  a.content.toolbar === b.content.toolbar &&
  JSON.stringify(a.content.flags) === JSON.stringify(b.content.flags) &&
  a.showChrome === b.showChrome &&
  a.showSettings === b.showSettings;

interface Props {
  frame: SketchFrame;
  commit: (fn: (s: Sketch) => Sketch) => void;
  /** The small version that sits beside the Frame's name on the canvas. */
  compact?: boolean;
  /** An edited Frame is showing its live widget, so Unpack reads that widget as it is now. */
  live?: boolean;
}

export const FramePackToggle: React.FC<Props> = ({
  frame,
  commit,
  compact = false,
  live = false,
}) => {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const { canUnpack } = usePlaygroundHost();
  const shell = frame.content.kind === 'shell' ? frame.content : null;
  if (frame.content.kind !== 'widget' && !shell) return null;
  const unpack =
    frame.content.kind === 'widget' ? frame.content.unpack : undefined;
  const mode: Mode = shell
    ? shell.packed
      ? 'packed'
      : 'unpacked'
    : unpack?.state === 'open'
      ? 'unpacked'
      : 'packed';

  const toUnpacked = async () => {
    setMessage(null);
    if (unpack && !live) {
      if (unpacking.has(frame.id)) return;
      commit((s) => reopenUnpacked(s, frame.id));
      return;
    }
    if (!canUnpack) {
      setMessage('Open this sketch in SpartBoard to edit the widget.');
      return;
    }
    if (unpacking.has(frame.id)) return;
    unpacking.add(frame.id);
    setBusy(true);
    try {
      const doc = frameWidgetDocument(frame.id);
      if (!doc) throw new Error('The widget has not finished loading');
      const out = await unpackFrame(frame, doc);
      // The page may have reloaded while the copy list loaded.
      if (frameWidgetDocument(frame.id) !== doc)
        throw new Error('The widget reloaded during unpack');
      commit((s) => {
        const now = s.frames.find((f) => f.id === frame.id);
        return now && sameWidget(now, frame)
          ? unpackInPlace(s, frame.id, out.pieces, !!unpack)
          : s;
      });
      if (out.truncated)
        setMessage('800 piece limit reached. Additional pieces were skipped.');
    } catch (err) {
      logError('playground.unpack', err);
      setMessage("This widget couldn't be opened for editing. Try again.");
    } finally {
      unpacking.delete(frame.id);
      setBusy(false);
    }
  };

  const select = (next: Mode) => {
    if (busy || next === mode) return;
    if (shell) commit((s) => setShellPacked(s, frame.id, next === 'packed'));
    else if (next === 'unpacked') void toUnpacked();
    else {
      setMessage(null);
      commit((s) => packFrame(s, frame.id).sketch);
    }
  };

  const options: { value: Mode; label: string }[] = [
    { value: 'packed', label: 'Preview' },
    { value: 'unpacked', label: 'Edit' },
  ];
  const status = message && (
    <p role="status" className="text-xs text-slate-700">
      {message}
    </p>
  );

  if (!compact) {
    return (
      <div className="grid gap-1.5" data-frame-pack={frame.id}>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <SegmentedControl
              value={mode}
              onChange={select}
              options={options}
              role="radiogroup"
              ariaLabel={shell ? 'Frame preview' : 'Widget pieces'}
              fullWidth
              anchor={tourAttr('playground.frame-unpack')}
            />
          </div>
          {busy && (
            <Loader2
              className="h-4 w-4 animate-spin text-slate-500"
              aria-label="Opening for editing"
            />
          )}
        </div>
        {status}
      </div>
    );
  }

  return (
    <div className="relative flex items-center">
      <div
        {...tourAttr('playground.frame-unpack')}
        role="radiogroup"
        aria-label={shell ? 'Frame preview' : 'Widget pieces'}
        data-frame-pack={frame.id}
        className="inline-flex items-center rounded-md bg-slate-100 p-0.5"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {options.map((o) => {
          const on = o.value === mode;
          return (
            // no-tour-anchor: one option of the Preview/Edit group, which carries the anchor
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={busy}
              onClick={() => select(o.value)}
              className={`inline-flex h-6 items-center gap-1 rounded px-2 text-xs font-semibold transition-colors disabled:opacity-60 ${
                on
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {busy && o.value === 'unpacked' && (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
              )}
              {o.label}
            </button>
          );
        })}
      </div>
      {message && (
        // Above the name row, so it never widens the row past its Frame.
        <p
          role="status"
          className="absolute bottom-full left-0 z-10 mb-1 w-max rounded-md bg-white px-2 py-1 text-xs text-slate-700 shadow-sm"
        >
          {message}
        </p>
      )}
    </div>
  );
};
