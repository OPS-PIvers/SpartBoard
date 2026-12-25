import { describe, expect, it } from 'vitest';
import { validateSchema } from '@/components/settings/schema/validateSchema';
import schema from './settings.schema';

describe('embed settings schema', () => {
  it('has no missing-default warnings (url/html/mode/refreshInterval all default in WIDGET_DEFAULTS)', () => {
    const result = validateSchema('embed', schema);
    expect(result.warnings).toEqual([]);
  });
});
