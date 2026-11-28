import { describe, expect, it, vi } from 'vitest';
import { createActivityWallImportAdapter } from './activityWallImportAdapter';

describe('Activity Wall import from a sent discussion', () => {
  it('reads the prompt as is, with no AI', async () => {
    const convert = vi.fn();
    const adapter = createActivityWallImportAdapter({
      defaults: {},
      save: vi.fn(),
      convert,
    });
    expect(adapter.supportedSources).toContain('discussion');
    const result = await adapter.parse({
      kind: 'discussion',
      prompt: '  Is it ever fair to break a rule?  ',
      title: ' Fair rules ',
    });
    expect(convert).not.toHaveBeenCalled();
    expect(result.data).toEqual({
      title: 'Fair rules',
      prompt: 'Is it ever fair to break a rule?',
      layout: 'wall',
      sections: [],
    });
    expect(adapter.validate(result.data).ok).toBe(true);
  });
});
