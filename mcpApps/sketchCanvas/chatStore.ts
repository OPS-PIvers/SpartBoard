import type { Sketch } from '@/functions/src/shared/sketch/types';
import { parseSketch } from '@/functions/src/shared/sketch/parse';
import {
  fitWidgetFrames,
  piecesFingerprint,
} from '@/components/playground/sketchOps';
import { tidyUnpackedFrames } from '@/components/playground/frameLayers';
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

export const CANVAS_SKETCH_META = 'spartboard/sketch';

export function readCanvasView(result: {
  structuredContent?: unknown;
  _meta?: unknown;
}): CanvasView | null {
  const data = result.structuredContent;
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  const meta =
    typeof result._meta === 'object' && result._meta !== null
      ? (result._meta as Record<string, unknown>)
      : {};
  const stored = meta[CANVAS_SKETCH_META];
  if (
    d.view !== 'sketch-canvas' ||
    typeof d.sketch_id !== 'string' ||
    typeof d.updated_at !== 'string' ||
    typeof stored !== 'object' ||
    stored === null
  )
    return null;
  return {
    view: 'sketch-canvas',
    sketch_id: d.sketch_id,
    updated_at: d.updated_at,
    open_url: typeof d.open_url === 'string' ? d.open_url : '',
    sketch: tidyUnpackedFrames(
      fitWidgetFrames(parseSketch(d.sketch_id, stored)),
      piecesFingerprint
    ),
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

export type ChatStop = 'stale' | 'gone' | 'refused';

export interface ChatStoreEvents {
  onSaved: (updatedAt: string) => void;
  onChange?: () => void;
  onStopped?: (why: ChatStop) => void;
  retired?: () => boolean;
}

export const CHAT_RETRY_MS = 3000;

export type ChatStore = SketchStore & {
  write: (s: Sketch) => Promise<SketchWriteResult>;
  current: () => Sketch;
  stopped: () => ChatStop | null;
};

export function createChatStore(
  view: CanvasView,
  call: CallTool,
  events: ChatStoreEvents
): ChatStore {
  let updatedAt = view.updated_at;
  let saved = picturesOf(view.sketch);
  let latest = view.sketch;
  let stoppedFor: ChatStop | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const write = (s: Sketch): Promise<SketchWriteResult> => {
    latest = s;
    if (retry) clearTimeout(retry);
    retry = null;
    events.onChange?.();
    const run = queue.then(() => save(s));
    queue = run.catch(() => {
      if (latest === s && !retry && !stoppedFor)
        retry = setTimeout(() => {
          retry = null;
          if (latest === s) void write(s).catch(() => undefined);
        }, CHAT_RETRY_MS);
    });
    return run;
  };
  return {
    current: () => latest,
    stopped: () => stoppedFor,
    subscribe: (_id, next) => {
      next({ sketch: latest, fromCache: false, hasPendingWrites: false });
      return () => undefined;
    },
    write,
  };

  async function save(s: Sketch): Promise<SketchWriteResult> {
    if (stoppedFor) return stoppedFor;
    if (events.retired?.()) return stop('stale');
    const res = await call('save_sketch_canvas', saveArgs(s, updatedAt, saved));
    const out = resultJson(res);
    if (res.isError || !out) {
      const text = res.content?.find((c) => c.type === 'text')?.text;
      throw new Error(text ?? 'The sketch could not be saved.');
    }
    if (out.saved !== true)
      return stop(
        out.reason === 'missing'
          ? 'gone'
          : out.reason === 'too_large'
            ? 'refused'
            : 'stale'
      );
    if (typeof out.updated_at === 'string') updatedAt = out.updated_at;
    saved = picturesOf(s);
    events.onSaved(updatedAt);
    return 'saved';
  }

  function stop(why: ChatStop): SketchWriteResult {
    stoppedFor = why;
    events.onStopped?.(why);
    return why;
  }
}
