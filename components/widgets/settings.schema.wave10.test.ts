import { describe, expect, it } from 'vitest';
import { validateSchema } from '@/components/settings/schema/validateSchema';
import type {
  Field,
  WidgetSettingsSchema,
} from '@/components/settings/schema/types';
import type { WidgetType } from '@/types';
import materialsSchema from './MaterialsWidget/settings.schema';
import pdfSchema from './PdfWidget/settings.schema';
import recessGearSchema from './RecessGear/settings.schema';
import scheduleSchema from './Schedule/settings.schema';
import seatingChartSchema from './SeatingChart/settings.schema';

const migratedSchemas = {
  materials: materialsSchema,
  'seating-chart': seatingChartSchema,
  schedule: scheduleSchema,
  recessGear: recessGearSchema,
  pdf: pdfSchema,
} satisfies Partial<Record<WidgetType, WidgetSettingsSchema>>;

describe('wave 10 settings-drawer widget migrations', () => {
  it.each(Object.entries(migratedSchemas))(
    '%s has a valid, warning-free schema',
    (type, schema) => {
      expect(validateSchema(type as WidgetType, schema)).toEqual({
        errors: [],
        warnings: [],
      });
    }
  );

  it('keeps custom fields limited to contextual editors and actions', () => {
    const customKeys = Object.fromEntries(
      Object.entries(migratedSchemas).map(([type, schema]) => [
        type,
        schema.groups.flatMap((group) =>
          (group.fields as ReadonlyArray<Field>)
            .filter((field) => field.type === 'custom')
            .map((field) => field.key)
        ),
      ])
    );

    expect(customKeys).toEqual({
      materials: ['title', 'selectedItems', 'titleFont'],
      'seating-chart': [],
      schedule: ['schedules'],
      recessGear: [],
      pdf: ['activePdfId'],
    });
    expect(
      Object.values(customKeys)
        .flat()
        .some((key) => /^(settings|settingsPanel|compositeControl)$/i.test(key))
    ).toBe(false);
  });
});
