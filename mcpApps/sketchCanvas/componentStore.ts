// My components in a Claude chat: listed, saved and removed through the connector.
import type { SavedComponent } from '@/types/sketch';
import { parseSavedComponent } from '@/utils/sketch';
import type { ComponentLibrary } from '@/components/playground/componentLibrary';

/** Same as functions/src/mcp/sketchTools.ts COMPONENTS_META. */
export const COMPONENTS_META = 'spartboard/components';

interface MetaResult {
  isError?: boolean;
  _meta?: unknown;
}

export type CallMetaTool = (
  name: string,
  args: Record<string, unknown>
) => Promise<MetaResult>;

/** The stored components a list result carries in its _meta, parsed as the page parses them. */
export function readComponents(res: MetaResult): SavedComponent[] | null {
  if (res.isError || typeof res._meta !== 'object' || res._meta === null)
    return null;
  const list = (res._meta as Record<string, unknown>)[COMPONENTS_META];
  if (!Array.isArray(list)) return null;
  return list.flatMap((c: unknown) => {
    if (typeof c !== 'object' || c === null) return [];
    const id = (c as { id?: unknown }).id;
    return typeof id === 'string' && id ? [parseSavedComponent(id, c)] : [];
  });
}

export function connectorComponentLibrary(
  call: CallMetaTool
): ComponentLibrary {
  const listeners = new Set<{
    next: (l: SavedComponent[]) => void;
    fail: (err: unknown) => void;
  }>();
  let asked = 0;
  // Only the newest list is shown, so an older reply landing late can't hide a new save.
  const refresh = async () => {
    const mine = (asked += 1);
    try {
      const list = readComponents(await call('list_sketch_components', {}));
      if (mine !== asked) return;
      if (!list) throw new Error('No components');
      listeners.forEach((l) => l.next(list));
    } catch (err) {
      if (mine === asked) listeners.forEach((l) => l.fail(err));
    }
  };
  const checked = async (name: string, args: Record<string, unknown>) => {
    const res = await call(name, args);
    if (res.isError) throw new Error(`${name} failed`);
    await refresh();
  };
  return {
    subscribe: (next, fail) => {
      const entry = { next, fail };
      listeners.add(entry);
      void refresh();
      return () => {
        listeners.delete(entry);
      };
    },
    save: (draft) =>
      checked('save_sketch_component_canvas', {
        name: draft.name,
        w: draft.w,
        h: draft.h,
        pieces: draft.pieces,
      }),
    remove: (id) => checked('delete_sketch_component', { component_id: id }),
  };
}
