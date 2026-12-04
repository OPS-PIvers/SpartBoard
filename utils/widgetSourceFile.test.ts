import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WIDGET_COMPONENTS } from '@/components/widgets/WidgetRegistry';
import { parseWidgetSourceFiles, widgetSourceFile } from './widgetSourceFile';

const source = readFileSync(
  resolve(process.cwd(), 'components/widgets/WidgetRegistry.ts'),
  'utf8'
);

const resolvesToFile = (spec: string): boolean =>
  ['.tsx', '.ts', '/index.tsx', '/index.ts'].some((ext) =>
    existsSync(resolve(process.cwd(), spec + ext))
  ) || existsSync(resolve(process.cwd(), spec));

describe('widgetSourceFile', () => {
  const map = parseWidgetSourceFiles(source);

  it('finds every registered widget', () => {
    expect([...map.keys()].sort()).toEqual(
      Object.keys(WIDGET_COMPONENTS).sort()
    );
  });

  it('points each widget at a real module', () => {
    for (const spec of map.values()) expect(resolvesToFile(spec)).toBe(true);
  });

  it('loads through the raw import', async () => {
    expect(await widgetSourceFile('clock')).toBe(
      'components/widgets/ClockWidget/Widget'
    );
  });
});
