// The Playground editor on an in-memory Sketch at /playground-editor-dev, for screenshots.
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  PAGE_HOST,
  PlaygroundHostContext,
} from '@/components/playground/playgroundHost';
import { memoryComponentLibrary } from '@/components/playground/componentLibrary';
import { componentFromSelection } from '@/components/playground/savedComponents';
import { PlaygroundEditor } from '@/components/playground/PlaygroundEditor';
import type { SketchEditor } from '@/components/playground/useSketchEditor';
import {
  addFrame,
  addPiece,
  addWidgetFrame,
  setPieceLink,
  setShellPacked,
  setWidgetOptions,
  type NewPiece,
} from '@/components/playground/sketchOps';
import type { WidgetType } from '@/types';
import {
  SKETCH_SCHEMA_VERSION,
  type SavedComponent,
  type Sketch,
} from '@/types/sketch';

const PERSON = {
  uid: 'mock-user-id',
  email: 'admin@example.com',
  name: 'Admin',
};

const emptySketch = (): Sketch => ({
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
});

// ?components=1 starts My components with the linked sample's toolbar and first card.
const seedComponents = (): SavedComponent[] => {
  if (new URLSearchParams(window.location.search).get('components') !== '1')
    return [];
  const s = linkedSeed(emptySketch());
  const boxes = s.pieces.filter((p) => p.kind === 'box' && !p.parentId);
  const named: [number, string][] = [
    [1, 'Assignment card'],
    [0, 'Filter and Select toolbar'],
  ];
  return named.flatMap(([i, name], n) => {
    const draft = boxes[i]
      ? componentFromSelection(s, [boxes[i].id], name)
      : null;
    return draft
      ? [
          {
            ...draft,
            id: `seed-${n}`,
            createdBy: PERSON,
            createdAt: n,
            updatedAt: n,
          },
        ]
      : [];
  });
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
  if (q.get('links') === '1') return linkedSeed(s);
  if (q.get('drag') === '1') return dragSeed(s);
  if (q.get('text') === '1') return textSeed(s);
  if (q.get('editor') === '1') return editorSeed(s);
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

// ?editor=1: the Quiz editor's header, tabs and question tools built from shared pieces.
const editorSeed = (start: Sketch): Sketch => {
  const r = addFrame(start, 'blank');
  let s = {
    ...r.sketch,
    frames: r.sketch.frames.map((f) =>
      f.id === r.frameId
        ? { ...f, name: 'Quiz editor pieces', w: 760, h: 420, fill: 'bg-white' }
        : f
    ),
  };
  const put = (component: NewPiece, x: number, y: number) => {
    s = addPiece(s, r.frameId, null, component, { x, y }).sketch;
  };
  put({ kind: 'component', component: 'EditableHeaderTitle' }, 24, 20);
  put({ kind: 'component', component: 'FolderSelectField' }, 560, 18);
  put({ kind: 'component', component: 'EditorTabs' }, 0, 70);
  put({ kind: 'component', component: 'AiActionButton' }, 250, 130);
  put({ kind: 'component', component: 'SplitButton' }, 370, 130);
  put({ kind: 'component', component: 'MetaSelect' }, 24, 190);
  put({ kind: 'component', component: 'ToolToggleLink' }, 380, 196);
  put(
    {
      kind: 'component',
      component: 'ToolToggleLink',
      props: { children: 'Accents', icon: 'Languages', on: true },
    },
    450,
    196
  );
  put({ kind: 'component', component: 'AddLink' }, 24, 250);
  put({ kind: 'component', component: 'StepNumberField' }, 180, 244);
  put({ kind: 'component', component: 'SessionBadge' }, 330, 250);
  put({ kind: 'component', component: 'ScorePill' }, 460, 246);
  put({ kind: 'component', component: 'StepToggleRow' }, 24, 300);
  put({ kind: 'component', component: 'CollapsibleSection' }, 400, 290);
  return s;
};

// ?text=1: a one-line text box as Unpack leaves it, and a plain wrapping one.
const textSeed = (start: Sketch): Sketch => {
  const r = addFrame(start, 'blank');
  let s = {
    ...r.sketch,
    frames: r.sketch.frames.map((f) =>
      f.id === r.frameId
        ? { ...f, name: 'Text boxes', w: 640, h: 420, fill: 'bg-white' }
        : f
    ),
  };
  s = addPiece(
    s,
    r.frameId,
    null,
    {
      kind: 'text',
      text: 'Counts in the gradebook, grade pushes and published results.',
      size: { w: 300, h: 20 },
      style: {
        textSize: 'text-sm',
        weight: 'font-semibold',
        textColor: 'text-slate-600',
        wrap: 'whitespace-nowrap',
        overflow: 'overflow-visible',
      },
    },
    { x: 40, y: 40 }
  ).sketch;
  return addPiece(
    s,
    r.frameId,
    null,
    {
      kind: 'text',
      text: 'A plain text box with a longer sentence that wraps across lines.',
      size: { w: 300, h: 48 },
      style: { textSize: 'text-base', textColor: 'text-slate-800' },
    },
    { x: 40, y: 160 }
  ).sketch;
};

// ?drag=1: the linked sample Unpacked on a roomy Frame, for group drag checks.
const dragSeed = (start: Sketch): Sketch => {
  const s = linkedSeed(start);
  const list = s.frames[0].id;
  return setShellPacked(
    {
      ...s,
      frames: s.frames.map((f, i) =>
        i === 0
          ? { ...f, w: 900, h: 720, sizesDesignedAt: [{ w: 900, h: 720 }] }
          : { ...f, x: f.x + 1000, y: f.y }
      ),
    },
    list,
    false
  );
};

// ?links=1: a Packed list Frame whose Filter and Monitor buttons open two other Frames.
const linkedSeed = (start: Sketch): Sketch => {
  let s = start;
  const frame = (name: string, box: [number, number, number, number]) => {
    const r = addFrame(s, 'blank');
    const [x, y, w, h] = box;
    s = {
      ...r.sketch,
      frames: r.sketch.frames.map((f) =>
        f.id === r.frameId
          ? { ...f, name, x, y, w, h, sizesDesignedAt: [{ w, h }] }
          : f
      ),
    };
    return r.frameId;
  };
  const list = frame('Assigned list', [0, 0, 440, 520]);
  const page = frame('Assignment page', [504, 0, 440, 460]);
  const filter = frame('Filter', [0, 584, 449, 461]);
  const add = (
    parent: string | null,
    spec: Parameters<typeof addPiece>[3],
    at: { x: number; y: number }
  ) => {
    const r = addPiece(s, list, parent, spec, at);
    s = r.sketch;
    return r.pieceId;
  };
  const row = (y: number, h: number) =>
    add(
      null,
      {
        kind: 'box',
        size: { w: 408, h },
        style: { padding: 'p-3' },
      },
      { x: 16, y }
    );
  const toolbar = row(16, 52);
  add(
    toolbar,
    {
      kind: 'component',
      component: 'Button',
      props: { children: 'Filter', variant: 'secondary' },
      size: { w: 77, h: 30 },
    },
    { x: 0, y: 0 }
  );
  add(
    toolbar,
    {
      kind: 'component',
      component: 'Button',
      props: { children: 'Select', variant: 'secondary' },
      size: { w: 78, h: 30 },
    },
    { x: 0, y: 0 }
  );
  let monitor = '';
  (
    [
      ['Unit 5 Vocabulary Quiz', 'Monitor', 93],
      ['Chapter 3 Quiz', 'Publish scores', 140],
      ['Cell Structure Exit Ticket', 'Open', 66],
    ] as const
  ).forEach(([title, action, w], i) => {
    const card = row(84 + i * 132, 116);
    add(
      card,
      { kind: 'text', text: title, size: { w: 200, h: 24 } },
      { x: 0, y: 0 }
    );
    const b = add(
      card,
      // Seeded at their drawn size, so saved samples fit before the editor measures them.
      {
        kind: 'component',
        component: 'Button',
        props: { children: action },
        size: { w, h: 30 },
      },
      { x: 0, y: 0 }
    );
    if (i === 0) monitor = b;
  });
  const layouts: Record<
    string,
    NonNullable<Sketch['pieces'][number]['layout']>
  > = {};
  for (const p of s.pieces)
    if (p.kind === 'box')
      layouts[p.id] = {
        direction: 'row',
        gap: 'gap-2',
        align: 'center',
        justify: p.y === 16 ? 'end' : 'between',
      };
  s = {
    ...s,
    pieces: s.pieces.map((p) =>
      layouts[p.id] ? { ...p, layout: layouts[p.id] } : p
    ),
  };
  const filterButton = s.pieces.find(
    (p) => p.kind === 'component' && p.props?.children === 'Filter'
  );
  if (filterButton)
    s = setPieceLink(s, filterButton.id, { frameId: filter, open: 'view' });
  s = setPieceLink(s, monitor, { frameId: page, open: 'view' });
  return setShellPacked(s, list, true);
};

const useLocalEditor = (): SketchEditor => {
  const [state, setState] = useState<{ sketch: Sketch; past: Sketch[] }>(
    () => ({ sketch: seed(), past: [] })
  );
  const live = useRef(state);
  useLayoutEffect(() => {
    live.current = state;
  }, [state]);
  return {
    sketch: state.sketch,
    load: 'ready',
    save: 'saved',
    canUndo: state.past.length > 0,
    canRedo: false,
    // Applied at once, like the real editor, so callers can read what fn returned.
    commit: (fn) => {
      const st = live.current;
      const next = { sketch: fn(st.sketch), past: [...st.past, st.sketch] };
      live.current = next;
      setState(next);
    },
    beginGesture: () => undefined,
    preview: (fn) => {
      const next = { ...live.current, sketch: fn(live.current.sketch) };
      live.current = next;
      setState(next);
    },
    endGesture: () => undefined,
    undo: () => {
      const st = live.current;
      if (!st.past.length) return;
      const next = {
        sketch: st.past[st.past.length - 1],
        past: st.past.slice(0, -1),
      };
      live.current = next;
      setState(next);
    },
    redo: () => undefined,
    saveNow: () => Promise.resolve(true),
  };
};

export const PlaygroundEditorDevHarness: React.FC = () => {
  const editor = useLocalEditor();
  const host = useMemo(
    () => ({
      ...PAGE_HOST,
      components: memoryComponentLibrary(seedComponents()),
    }),
    []
  );
  if (!editor.sketch) return null;
  return (
    <PlaygroundHostContext value={host}>
      <PlaygroundEditor editor={editor} sketch={editor.sketch} />
    </PlaygroundHostContext>
  );
};
