import { expect, it } from 'vitest';
import { WIDGET_CONFIG_MIGRATIONS } from '@/utils/migration';

it('has no widget config migrations the connector would need to stamp', () => {
  expect(WIDGET_CONFIG_MIGRATIONS).toEqual({});
});
