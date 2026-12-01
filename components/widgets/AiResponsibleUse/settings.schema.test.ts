import { describe, it, expect } from 'vitest';
import schema from './settings.schema';
import { validateSchema } from '@/components/settings/schema/validateSchema';

describe('ai-responsible-use settings schema', () => {
  it('passes validateSchema with no errors', () => {
    const result = validateSchema('ai-responsible-use', schema);
    expect(result.errors).toEqual([]);
  });
});
