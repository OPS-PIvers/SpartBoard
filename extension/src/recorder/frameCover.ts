import type { FrameRef } from './messages';

export interface CoverFrame {
  frameId: number;
  parentFrameId: number;
  url: string;
}

export function framesToCover(
  frames: readonly CoverFrame[],
  unconfirmed: readonly number[]
): FrameRef[] | null {
  const byId = new Map(frames.map((f) => [f.frameId, f]));
  const children = frames
    .filter((f) => f.parentFrameId === 0)
    .sort((a, b) => a.frameId - b.frameId);
  const out = new Map<number, FrameRef>();
  for (const id of unconfirmed) {
    let f = byId.get(id);
    while (f && f.parentFrameId !== 0) f = byId.get(f.parentFrameId);
    if (!f) return null;
    const child = f;
    out.set(child.frameId, {
      url: child.url,
      index: children.findIndex((c) => c.frameId === child.frameId),
    });
  }
  return [...out.values()];
}

export function frameElementIn(
  doc: Document,
  url: string,
  index: number
): Element | null {
  const frames = Array.from(doc.querySelectorAll('iframe, frame'));
  const byUrl = frames.filter((f) => {
    const src = (f as HTMLIFrameElement).src;
    return !!src && src === url;
  });
  if (byUrl.length === 1) return byUrl[0];
  return frames[index] ?? null;
}
