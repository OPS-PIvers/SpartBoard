// The Playground editor on an in-memory Sketch at /playground-editor-dev, for screenshots. ?layout=rail|list|sections
import React, { useMemo, useState } from 'react';
import { PlaygroundEditor } from '@/components/playground/PlaygroundEditor';
import type { LeftPanelLayout } from '@/components/playground/PlaygroundLeftPanel';
import type { SketchEditor } from '@/components/playground/useSketchEditor';
import { addFrame, addPiece } from '@/components/playground/sketchOps';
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
  return s;
};

const LAYOUTS: LeftPanelLayout[] = ['rail', 'list', 'sections'];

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
  };
};

export const PlaygroundEditorDevHarness: React.FC = () => {
  const layout = useMemo(() => {
    const v = new URLSearchParams(window.location.search).get('layout');
    return LAYOUTS.find((l) => l === v) ?? 'rail';
  }, []);
  const editor = useLocalEditor();
  if (!editor.sketch) return null;
  return (
    <PlaygroundEditor
      editor={editor}
      sketch={editor.sketch}
      leftPanelLayout={layout}
    />
  );
};
