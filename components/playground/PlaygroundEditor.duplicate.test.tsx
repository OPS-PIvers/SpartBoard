import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  SKETCH_SCHEMA_VERSION,
  type Sketch,
} from '@/functions/src/shared/sketch/types';
import { memoryComponentLibrary } from './componentLibrary';
import { PlaygroundEditor } from './PlaygroundEditor';
import { PAGE_HOST, PlaygroundHostContext } from './playgroundHost';
import { addFrame } from './sketchOps';
import type { SketchEditor } from './useSketchEditor';

vi.mock('./touchGestures', async (load) => ({
  ...(await load()),
  useNarrowScreen: () => true,
}));
vi.mock('@/config/firebase', () => ({ db: {}, storage: {}, auth: {} }));

const PERSON = { uid: 'u', email: 'a@b.c', name: 'A' };
const emptySketch: Sketch = {
  id: 's',
  schemaVersion: SKETCH_SCHEMA_VERSION,
  title: 'Sketch',
  status: 'open',
  createdBy: PERSON,
  updatedBy: PERSON,
  createdAt: 0,
  updatedAt: 0,
  frames: [],
  pieces: [],
  instructions: [],
};
const framesSketch = (count: number) =>
  Array.from({ length: count }).reduce<Sketch>(
    (s) => addFrame(s, 'blank').sketch,
    emptySketch
  );

const latest = { frames: 0 };
const Harness = ({ count }: { count: number }) => {
  const [sketch, setSketch] = useState(() => framesSketch(count));
  useLayoutEffect(() => {
    latest.frames = sketch.frames.length;
  });
  const noop = () => undefined;
  const editor: SketchEditor = {
    sketch,
    load: 'ready',
    save: 'saved',
    canUndo: false,
    canRedo: false,
    commit: (mutate) => setSketch(mutate),
    preview: (mutate) => setSketch(mutate),
    beginGesture: noop,
    endGesture: noop,
    undo: noop,
    redo: noop,
    saveNow: () => Promise.resolve(true),
    reloadTheirs: noop,
    keepMine: noop,
  };
  return (
    <PlaygroundHostContext.Provider
      value={{
        ...PAGE_HOST,
        savesPicture: false,
        components: memoryComponentLibrary(),
      }}
    >
      <PlaygroundEditor editor={editor} sketch={sketch} />
    </PlaygroundHostContext.Provider>
  );
};

const press = (key: string) =>
  fireEvent.keyDown(window, { key, ctrlKey: true });

describe('PlaygroundEditor frame duplicate and copy', () => {
  it.each([1, 2])('Ctrl+D duplicates %i selected frames', (count) => {
    render(<Harness count={count} />);
    press('a');
    press('d');
    expect(latest.frames).toBe(count * 2);
  });

  it('leaves Ctrl+D to the browser with nothing selected', () => {
    render(<Harness count={1} />);
    expect(press('d')).toBe(true);
    expect(latest.frames).toBe(1);
  });

  it('leaves Ctrl+Shift+D to the browser', () => {
    render(<Harness count={2} />);
    press('a');
    expect(
      fireEvent.keyDown(window, { key: 'D', ctrlKey: true, shiftKey: true })
    ).toBe(true);
    expect(latest.frames).toBe(2);
  });

  it('enables Paste on a narrow screen after copying several frames', () => {
    render(<Harness count={2} />);
    press('a');
    expect(screen.getByRole('button', { name: 'Paste' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(screen.getByRole('button', { name: 'Paste' })).toBeEnabled();
  });
});
