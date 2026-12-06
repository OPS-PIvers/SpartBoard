// An edited widget Frame, Packed: its Pieces run as a live preview, and a click on a widget button opens the live widget there.
import React, { useState } from 'react';
import type { SketchFrame, SketchPiece, SketchPoint } from '@/types/sketch';
import { tokenHex } from '@/config/playgroundTokens';
import type { PackedNav } from './prototypeLinks';
import { PackedFrame } from './PackedFrame';
import { WorkingWidgetFrame } from './WorkingWidgetFrame';
import { widgetWindowSize } from './sketchOps';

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

export const PackedWidgetFrame: React.FC<Props> = (props) => {
  const { frame, nav, onNav, onSelect } = props;
  const live = nav.live === true;
  // The live widget loads on first hover, so a click opens it without waiting.
  const [mounted, setMounted] = useState(false);
  const [run, setRun] = useState(0);
  const [testClick, setTestClick] = useState<
<<<<<<< HEAD
    (SketchPoint & { n: number; enter?: boolean }) | null
  >(null);
  // A test click waits for its answer, so a double-click doesn't press the button twice.
  const [answered, setAnswered] = useState(0);
  const pending = !!testClick && answered !== testClick.n;
=======
    (SketchPoint & { n: number }) | null
  >(null);
>>>>>>> 435f712d832da6a3d7dcfa14be4f612d9f9f8be7
  // Back to the edited version: the next test starts from a fresh widget.
  const [wasLive, setWasLive] = useState(live);
  if (wasLive !== live) {
    setWasLive(live);
    if (!live) {
      setRun((r) => r + 1);
      setTestClick(null);
    }
  }
  if (frame.content.kind !== 'widget') return null;
  const widget = frame.content;
  const win = widgetWindowSize(frame);

  return (
    <div
      className="absolute inset-0"
      data-testid="playground-packed-widget"
      onPointerEnter={() => setMounted(true)}
      // A hidden widget page per Frame the pointer passed would keep running.
      onPointerLeave={() => {
<<<<<<< HEAD
        if (live) return;
        setMounted(false);
        setTestClick(null);
      }}
      // Double-click anywhere else opens the live widget, ready to use.
      onDoubleClickCapture={() => {
        if (live || pending) return;
        setMounted(true);
        setTestClick((t) => ({ x: 0, y: 0, n: (t?.n ?? 0) + 1, enter: true }));
        onNav({ page: frame.id, overlay: null, live: true });
=======
        if (!live) setMounted(false);
>>>>>>> 435f712d832da6a3d7dcfa14be4f612d9f9f8be7
      }}
    >
      {mounted && (
        <div
          className="absolute left-0 top-0"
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
            windowColor={tokenHex(frame.fill)}
            testClick={testClick}
            onTestClick={(clicked) => {
<<<<<<< HEAD
              setAnswered(testClick?.n ?? 0);
=======
>>>>>>> 435f712d832da6a3d7dcfa14be4f612d9f9f8be7
              if (clicked) onNav({ page: frame.id, overlay: null, live: true });
            }}
            onSelect={onSelect}
            className="bg-slate-50"
          />
        </div>
      )}
      {!live && (
        <PackedFrame
          {...props}
          onUnlinkedClick={(at) => {
<<<<<<< HEAD
            if (pending) return;
=======
>>>>>>> 435f712d832da6a3d7dcfa14be4f612d9f9f8be7
            setMounted(true);
            setTestClick((t) => ({ ...at, n: (t?.n ?? 0) + 1 }));
          }}
        />
      )}
    </div>
  );
};
