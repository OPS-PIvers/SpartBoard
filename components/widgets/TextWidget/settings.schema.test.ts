import { describe, expect, it } from 'vitest';
import { validateSchema } from '@/components/settings/schema/validateSchema';
import { isFieldVisible } from '@/components/settings/schema/types';
import { makeCtx } from '@/components/settings/renderer/fields/testUtils';
import schema from './settings.schema';

const noteFields = () =>
  schema.groups.find((group) => group.id === 'display')?.fields ?? [];

describe('text settings schema', () => {
  it('validates with no errors or warnings', () => {
    const result = validateSchema('text', schema);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('shows note color and vertical alignment', () => {
    expect(
      noteFields()
        .filter((field) => isFieldVisible(field, makeCtx()))
        .map((field) => field.key)
    ).toEqual(['bgColor', 'verticalAlign']);
  });

  it('reads the widget defaults when note keys are unset', () => {
    const ctx = makeCtx();
    const [bgColor, verticalAlign] = noteFields();
    expect(bgColor.readValue?.(ctx)).toBe('#fef9c3');
    expect(verticalAlign.readValue?.(ctx)).toBe('center');
  });
});
