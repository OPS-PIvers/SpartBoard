import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { widgetViewsFor } from '@/components/playground/workingWidget/widgetViews';
import { WIDGET_TYPE_LIST } from '@/functions/src/mcp/widgetTypeList';
import { WIDGET_FRAME_LIST } from '@/functions/src/mcp/widgetFrameList';
import type { WidgetType } from '@/types';
import { writeGenerated } from './helpers/writeGenerated';

const FILE = resolve(process.cwd(), 'functions/src/mcp/widgetFrameList.ts');

const expected = () =>
  Object.fromEntries(
    WIDGET_TYPE_LIST.map((t) => {
      const type = t as WidgetType;
      const views = widgetViewsFor(type).map((v) => v.id);
      return [
        t,
        {
          w: WIDGET_DEFAULTS[type]?.w ?? 400,
          h: WIDGET_DEFAULTS[type]?.h ?? 400,
          ...(views.length ? { views } : {}),
        },
      ];
    })
  );

describe('connector widget Frame list', () => {
  it('matches widgetDefaults and widgetViews (UPDATE_WIDGET_FRAME_LIST=1 rewrites it)', async () => {
    const list = expected();
    if (process.env.UPDATE_WIDGET_FRAME_LIST) {
      await writeGenerated(
        FILE,
        `// Generated from config/widgetDefaults.ts and components/playground/workingWidget/widgetViews.ts by tests/mcpWidgetFrameList.test.ts; rerun it with UPDATE_WIDGET_FRAME_LIST=1.\nexport interface WidgetFrameEntry {\n  w: number;\n  h: number;\n  views?: readonly string[];\n}\n\nexport const WIDGET_FRAME_LIST = JSON.parse(String.raw\`${JSON.stringify(list, null, 2)}\`) as Readonly<Record<string, WidgetFrameEntry>>;\n`
      );
      return;
    }
    expect(WIDGET_FRAME_LIST).toEqual(list);
  });
});
