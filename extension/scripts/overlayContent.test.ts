import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('overlay tailwind content', () => {
  it('scans the tip text renderer so its link classes are generated', () => {
    const src = readFileSync(
      'extension/scripts/tailwind.overlay.config.ts',
      'utf8'
    );
    expect(src).toContain('GuidedLearning/utils/richText.tsx');
  });
});
