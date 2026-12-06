// Reads and saves the sketch canvas through the connector, for the Playground editor in a Claude chat.
import type { Sketch } from '@/types/sketch';
import { parseSketch } from '@/utils/sketch';
import {
  toStored,
  type SketchStore,
  type SketchWriteResult,
} from '@/components/playground/useSketchEditor';

export interface CanvasView {
  view: 'sketch-canvas';
  sketch_id: string;
  updated_at: string;
  open_url: string;
  sketch: Sketch;
}

/** A tool result the canvas can draw, with the Sketch parsed the way the Playground page parses it. */
export function readCanvasView(data: unknown): CanvasView | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  if (
    d.view !== 'sketch-canvas' ||
    typeof d.sketch_id !== 'string' ||
    typeof d.updated_at !== 'string' ||
    typeof d.sketch !== 'object' ||
    d.sketch === null
  )
    return null;
  return {
    view: 'sketch-canvas',
    sketch_id: d.sketch_id,
    updated_at: d.updated_at,
    open_url: typeof d.open_url === 'string' ? d.open_url : '',
    sketch: parseSketch(d.sketch_id, d.sketch),
  };
}

export interface ToolResult {
  isError?: boolean;
  content?: { type: string; text?: string }[];
}

export type CallTool = (
  name: string,
  args: Record<string, unknown>
) => Promise<ToolResult>;

/** Same as functions/src/mcp/sketchTools.ts PICTURE_KEPT: an unchanged picture stays out of the save. */
export const PICTURE_KEPT = 'kept';

const resultJson = (res: ToolResult): Record<string, unknown> | null => {
  const text = res.content?.find((c) => c.type === 'text')?.text;
  if (!text) return null;
  try {
    const v: unknown = JSON.parse(text);
    return typeof v === 'object' && v !== null
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

const pictureOf = (p: Record<string, unknown>): string | null =>
  p.kind === 'box' && typeof p.picture === 'string' ? p.picture : null;

/** The arguments save_sketch_canvas takes, with pictures the server already has sent as kept. */
export function saveArgs(
  s: Sketch,
  updatedAt: string,
  savedPictures: ReadonlyMap<string, string>
): Record<string, unknown> {
  const stored = toStored(s);
  const pieces = (stored.pieces as Record<string, unknown>[]).map((p) => {
    const pic = pictureOf(p);
    return pic !== null && savedPictures.get(String(p.id)) === pic
      ? { ...p, picture: PICTURE_KEPT }
      : p;
  });
  return {
    sketch_id: s.id,
    updated_at: updatedAt,
    title: s.title,
    frames: stored.frames,
    pieces,
    instructions: stored.instructions,
    ...(s.chosenFrameId ? { chosen_frame_id: s.chosenFrameId } : {}),
  };
}

const picturesOf = (s: Sketch): Map<string, string> =>
  new Map(
    s.pieces.flatMap((p) =>
      p.kind === 'box' && p.picture ? [[p.id, p.picture] as const] : []
    )
  );

export interface ChatStoreEvents {
  onSaved: (updatedAt: string) => void;
  /** A newer save exists or the sketch was deleted: this canvas stops saving. */
  onStopped?: (why: 'stale' | 'gone') => void;
  /** True once a newer canvas for this sketch took over; saves stop here. */
  retired?: () => boolean;
}

/** One open canvas: hands the editor the latest Sketch it has, then saves through the connector. */
export function createChatStore(
  view: CanvasView,
  call: CallTool,
  events: ChatStoreEvents
): SketchStore & { current: () => Sketch } {
  let updatedAt = view.updated_at;
  let saved = picturesOf(view.sketch);
  // The full screen editor mounts again each time it opens, from the last edit it handed over.
  let latest = view.sketch;
  let queue: Promise<unknown> = Promise.resolve();
  return {
    current: () => latest,
    subscribe: (_id, next) => {
      next({ sketch: latest, fromCache: false, hasPendingWrites: false });
      return () => undefined;
    },
    // Saves run one at a time: each names the updated_at the one before it returned.
    write: (s) => {
      latest = s;
      const run = queue.then(() => save(s));
      queue = run.catch(() => undefined);
      return run;
    },
  };

  async function save(s: Sketch): Promise<SketchWriteResult> {
    if (events.retired?.()) return stop('stale');
    const res = await call('save_sketch_canvas', saveArgs(s, updatedAt, saved));
    const out = resultJson(res);
    if (res.isError || !out) {
      const text = res.content?.find((c) => c.type === 'text')?.text;
      throw new Error(text ?? 'The sketch could not be saved.');
    }
    if (out.saved !== true)
      return stop(out.reason === 'missing' ? 'gone' : 'stale');
    if (typeof out.updated_at === 'string') updatedAt = out.updated_at;
    saved = picturesOf(s);
    events.onSaved(updatedAt);
    return 'saved';
  }

  function stop(why: 'stale' | 'gone'): SketchWriteResult {
    events.onStopped?.(why);
    return why;
  }
}
