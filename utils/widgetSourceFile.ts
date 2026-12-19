import type { WidgetType } from '@/types';

const ENTRY =
  /^\s{2}'?([\w-]+)'?:\s*lazy(?:Named)?\(\s*(?:\(\)\s*=>\s*)?import\('(?:\.\/|@\/components\/widgets\/)([^']+)'\)/gm;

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
