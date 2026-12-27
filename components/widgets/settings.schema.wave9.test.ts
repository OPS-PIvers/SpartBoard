import { describe, expect, it } from 'vitest';
import { validateSchema } from '@/components/settings/schema/validateSchema';
import type {
  Field,
  WidgetSettingsSchema,
} from '@/components/settings/schema/types';
import type { WidgetType } from '@/types';
import bloomsTaxonomySchema from './BloomsTaxonomy/settings.schema';
import countdownSchema from './Countdown/settings.schema';
import needDoPutThenSchema from './NeedDoPutThen/settings.schema';
import stationsSchema from './Stations/settings.schema';
import workSymbolsSchema from './WorkSymbols/settings.schema';

const migratedSchemas = {
  countdown: countdownSchema,
  'work-symbols': workSymbolsSchema,
  'blooms-taxonomy': bloomsTaxonomySchema,
  'need-do-put-then': needDoPutThenSchema,
  stations: stationsSchema,
} satisfies Partial<Record<WidgetType, WidgetSettingsSchema>>;

describe('wave 9 settings-drawer widget migrations', () => {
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
      countdown: ['startDate', 'eventDate'],
      'work-symbols': [],
      'blooms-taxonomy': [],
      'need-do-put-then': [
        'needItems',
        'doItems',
        'putItems',
        'thenItems',
        'doItems',
        'sections',
      ],
      stations: ['stations'],
    });
    expect(
      Object.values(customKeys)
        .flat()
        .some((key) => /^(settings|settingsPanel|compositeControl)$/i.test(key))
    ).toBe(false);
  });
});
