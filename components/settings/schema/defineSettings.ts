import type { WidgetSettingsSchema } from './types';

export function defineSettings<C>(
  schema: WidgetSettingsSchema<C>
): WidgetSettingsSchema {
  return schema as WidgetSettingsSchema;
}
