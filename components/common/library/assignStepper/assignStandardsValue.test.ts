import { describe, expect, it } from 'vitest';
import type { GradebookTargetTag } from '@/utils/gradebook/gradebookCore';
import { formatStandardsValue } from './assignStandardsValue';

const tag = (id: string, code?: string): GradebookTargetTag => ({
  id,
  kind: 'standard',
  label: `Label ${id}`,
  ...(code ? { code } : {}),
});

describe('formatStandardsValue', () => {
  it('says None with nothing tagged', () => {
    expect(formatStandardsValue([])).toBe('None');
  });

  it('lists up to three codes, falling back to the label', () => {
    expect(formatStandardsValue([tag('a', 'RL.5.1'), tag('b')])).toBe(
      'RL.5.1, Label b'
    );
  });

  it('counts past three', () => {
    expect(formatStandardsValue([tag('a'), tag('b'), tag('c'), tag('d')])).toBe(
      '4 standards'
    );
  });
});
