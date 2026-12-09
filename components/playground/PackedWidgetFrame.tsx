// An edited widget Frame, Packed: its Pieces run as a live preview, and a click on a widget button opens the live widget there.
import React, { useMemo, useState } from 'react';
import type { SketchFrame, SketchPiece, SketchPoint } from '@/types/sketch';
import { tokenHex } from '@/config/playgroundTokens';
import type { PackedNav } from './prototypeLinks';
import { PackedFrame } from './PackedFrame';
import { WorkingWidgetFrame } from './WorkingWidgetFrame';
import { widgetWindowSize } from './sketchOps';
import { addedPieces, liveEdits } from './liveEdits';
import { frameFlagsKey, reportFrameFlags } from './frameFlags';

interface Props {
  frame: SketchFrame;
  frames: readonly SketchFrame[];
  piecesByFrame: ReadonlyMap<string, SketchPiece[]>;
  zoom: number;
  nav: PackedNav;
  onNav: (nav: PackedNav) => void;
  onSelect: () => void;
  panning: boolean;
}

const noop = (): void => undefined;

export const PackedWidgetFrame: React.FC<Props> = (props) => {
  const { frame, nav, onNav, onSelect } = props;
  const live = nav.live === true;
  // The live widget loads on first hover, so a click opens it without waiting.
  const [mounted, setMounted] = useState(false);
  const [run, setRun] = useState(0);
  const [testClick, setTestClick] = useState<
    (SketchPoint & { n: number; enter?: boolean }) | null
  >(null);
  // A test click waits for its answer, so a double-click doesn't press the button twice.
  const [answered, setAnswered] = useState(0);
  const pending = !!testClick && !testClick.enter && answered !== testClick.n;
  // Back to the edited version: the next test starts from a fresh widget.
  const [wasLive, setWasLive] = useState(live);
  if (wasLive !== live) {
    setWasLive(live);
    if (!live) {
      setRun((r) => r + 1);
      setTestClick(null);
      setAnswered(0);
    }
  }
  const edits = useMemo(
    () =>
      frame.content.kind === 'widget'
        ? liveEdits(
            frame.content.unpack?.base,
            props.piecesByFrame.get(frame.id) ?? []
          )
        : [],
    [frame, props.piecesByFrame]
  );
  // Pieces added in Edit can't go into the live widget, so they draw over it.
  const added = useMemo(() => {
    if (frame.content.kind !== 'widget') return null;
    const list = addedPieces(
      frame.content.unpack?.base,
      props.piecesByFrame.get(frame.id) ?? []
    );
    return list.length ? new Map([[frame.id, list]]) : null;
  }, [frame, props.piecesByFrame]);
  const movedIds = useMemo(
    () =>
      new Set(edits.flatMap((e) => (e.id && (e.move || e.size) ? [e.id] : []))),
    [edits]
  );
  if (frame.content.kind !== 'widget') return null;
  const widget = frame.content;
  const win = widgetWindowSize(frame);

  return (
    <div
      className="absolute inset-0 rounded-[inherit]"
      data-testid="playground-packed-widget"
      onPointerEnter={() => setMounted(true)}
      // A hidden widget page per Frame the pointer passed would keep running.
      onPointerLeave={() => {
        // A click still waiting for the widget keeps it loaded.
        if (live || pending) return;
        setMounted(false);
        setTestClick(null);
        setAnswered(0);
      }}
      // Double-click anywhere else opens the live widget, ready to use.
      onDoubleClickCapture={() => {
        if (live) return;
        setMounted(true);
        setTestClick((t) => ({ x: 0, y: 0, n: (t?.n ?? 0) + 1, enter: true }));
        onNav({ page: frame.id, overlay: null, live: true });
      }}
    >
      {mounted && (
        <div
          className="absolute inset-0 overflow-hidden rounded-[inherit]"
          style={{
            opacity: live ? 1 : 0,
            pointerEvents: live ? 'auto' : 'none',
          }}
          inert={!live}
          data-sketch-picture={live ? undefined : 'exclude'}
        >
          <WorkingWidgetFrame
            key={run}
            widgetType={widget.widgetType}
            fixture={widget.fixture}
            w={win.w}
            h={win.h}
            showChrome={frame.showChrome}
            showSettings={frame.showSettings}
            showToolbar={widget.toolbar === true}
            view={widget.view}
            clicks={widget.clicks}
            flags={widget.flags}
            onFlagsAsked={(asked) =>
              reportFrameFlags(frameFlagsKey(frame), asked)
            }
            windowColor={tokenHex(frame.fill)}
            edits={edits}
            testClick={testClick}
            onTestClick={(clicked) => {
              setAnswered(testClick?.n ?? 0);
              if (clicked) onNav({ page: frame.id, overlay: null, live: true });
            }}
            onSelect={onSelect}
          />
        </div>
      )}
      {live && added && (
        <div
          className="pointer-events-none absolute inset-0"
          inert
          data-testid="playground-live-added"
        >
          <PackedFrame
            {...props}
            piecesByFrame={added}
            nav={{ page: frame.id, overlay: null }}
            onNav={noop}
            onSelect={noop}
          />
        </div>
      )}
      {!live && (
        <PackedFrame
          {...props}
          movedIds={movedIds}
          onUnlinkedClick={(at) => {
            if (pending) return;
            setMounted(true);
            setTestClick((t) => ({ ...at, n: (t?.n ?? 0) + 1 }));
          }}
        />
      )}
    </div>
  );
};
