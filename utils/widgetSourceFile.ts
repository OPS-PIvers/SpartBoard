// Maps a widget type to the module its registry entry loads, for Unpacked Piece origins (plan D28).

import type { WidgetType } from '@/types';

const ENTRY =
  /^\s{2}'?([\w-]+)'?:\s*lazy(?:Named)?\(\s*(?:\(\)\s*=>\s*)?import\('(?:\.\/|@\/components\/widgets\/)([^']+)'\)/gm;

/** Reads WIDGET_COMPONENTS out of WidgetRegistry.ts source into type -> repo-relative module path. */
export function parseWidgetSourceFiles(
  registrySource: string
): Map<string, string> {
  const start = registrySource.indexOf('export const WIDGET_COMPONENTS');
  const end = registrySource.indexOf('\n};', start);
  const block =
    start >= 0
      ? registrySource.slice(start, end > start ? end : undefined)
      : '';
  const out = new Map<string, string>();
  for (const m of block.matchAll(ENTRY)) {
    if (!out.has(m[1])) out.set(m[1], `components/widgets/${m[2]}`);
  }
  return out;
}

let loading: Promise<Map<string, string>> | null = null;

/** The widget's own module (no extension), or undefined when the registry has no entry. */
export async function widgetSourceFile(
  widgetType: WidgetType
): Promise<string | undefined> {
  loading ??= import('@/components/widgets/WidgetRegistry.ts?raw')
    .then((m) => parseWidgetSourceFiles(m.default))
    .catch((err: unknown) => {
      loading = null;
      throw err;
    });
  return (await loading).get(widgetType);
}
