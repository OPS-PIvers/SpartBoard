// The Playground editor on an in-memory Sketch at /playground-editor-dev, for screenshots.
import React, { useState } from 'react';
import { PlaygroundEditor } from '@/components/playground/PlaygroundEditor';
import type { SketchEditor } from '@/components/playground/useSketchEditor';
import {
  addFrame,
  addPiece,
  addWidgetFrame,
  setWidgetOptions,
} from '@/components/playground/sketchOps';
import type { WidgetType } from '@/types';
import { SKETCH_SCHEMA_VERSION, type Sketch } from '@/types/sketch';

const PERSON = {
  uid: 'mock-user-id',
  email: 'admin@example.com',
  name: 'Admin',
};

const seed = (): Sketch => {
  let s: Sketch = {
    id: 'harness-sketch',
    schemaVersion: SKETCH_SCHEMA_VERSION,
    title: 'Untitled sketch',
    status: 'open',
    createdBy: PERSON,
    updatedBy: PERSON,
    createdAt: 0,
    updatedAt: 0,
    frames: [],
    pieces: [],
    instructions: [],
  };
  // ?widget=quiz&view=results&toolbar=1 starts on one working widget Frame.
  const q = new URLSearchParams(window.location.search);
  const widget = q.get('widget');
  if (widget) {
    const r = addWidgetFrame(s, widget as WidgetType);
    return setWidgetOptions(r.sketch, r.frameId, {
      view: q.get('view'),
      showToolbar: q.get('toolbar') === '1',
    });
  }
  const f = addFrame(s, 'standard');
  s = f.sketch;
  s = addPiece(
    s,
    f.frameId,
    null,
    { kind: 'divider' },
    { x: 8, y: 160 }
  ).sketch;
  s = addPiece(
    s,
    f.frameId,
    null,
    { kind: 'component', component: 'Button' },
    { x: 290, y: 250 }
  ).sketch;
  // ?demo=1 adds more Frames, like a working sketch.
  if (q.get('demo') === '1') {
    const w = addWidgetFrame(s, 'quiz');
    s = setWidgetOptions(w.sketch, w.frameId, { view: 'assigned' });
    s = addFrame(s, 'assignment').sketch;
    s = addFrame(s, 'blank').sketch;
  }
  return s;
};

const useLocalEditor = (): SketchEditor => {
  const [state, setState] = useState<{ sketch: Sketch; past: Sketch[] }>(
    () => ({ sketch: seed(), past: [] })
  );
  return {
    sketch: state.sketch,
    load: 'ready',
    save: 'saved',
    canUndo: state.past.length > 0,
    canRedo: false,
    commit: (fn) =>
      setState((st) => ({
        sketch: fn(st.sketch),
        past: [...st.past, st.sketch],
      })),
    beginGesture: () => undefined,
    preview: (fn) => setState((st) => ({ ...st, sketch: fn(st.sketch) })),
    endGesture: () => undefined,
    undo: () =>
      setState((st) =>
        st.past.length
          ? { sketch: st.past[st.past.length - 1], past: st.past.slice(0, -1) }
          : st
      ),
    redo: () => undefined,
    saveNow: () => Promise.resolve(true),
  };
};

export const PlaygroundEditorDevHarness: React.FC = () => {
  const editor = useLocalEditor();
  if (!editor.sketch) return null;
  return <PlaygroundEditor editor={editor} sketch={editor.sketch} />;
};
