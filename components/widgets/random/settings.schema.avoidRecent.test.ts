import { describe, it, expect } from 'vitest';
import type { FieldCtx } from '@/components/settings/schema/types';
import randomSchema from './settings.schema';

const field = randomSchema.groups
  .flatMap((group) => group.fields)
  .find((f) => f.key === 'avoidRecentPartners');
const ctx = {} as unknown as FieldCtx;

describe('random settings: avoid recent partners', () => {
  it('forgets past rounds when turned off', () => {
    expect(field?.toPatch?.(false, ctx)).toEqual({
      avoidRecentPartners: false,
      recentGroupings: [],
    });
  });

  it('keeps past rounds when turned on', () => {
    expect(field?.toPatch?.(true, ctx)).toEqual({
      avoidRecentPartners: true,
    });
  });
});
