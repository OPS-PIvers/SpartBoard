import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
});

describe('lazy widget schemas', () => {
  it('throws on a sync use before loading and works after', async () => {
    const v = await import('./widgetConfigValidator');
    expect(() => v.hasWidgetSchema('clock')).toThrow(/before they loaded/);
    await v.loadWidgetSchemas();
    expect(v.hasWidgetSchema('clock')).toBe(true);
    expect(v.checkWidgetSettings('clock', { showSeconds: true }).ok).toBe(true);
    expect(v.checkWidgetSettings('clock', { showSeconds: 'x' }).ok).toBe(false);
  });

  it('loads once for concurrent callers', async () => {
    const v = await import('./widgetConfigValidator');
    const [a, b] = await Promise.all([
      v.loadWidgetSchemas(),
      v.loadWidgetSchemas(),
    ]);
    expect(a).toBe(b);
  });

  it('canUseWidget loads the schemas itself', async () => {
    const config = await import('./boardConfig');
    const v = await import('./widgetConfigValidator');
    const result = await config.canUseWidget(
      {
        isAdmin: true,
        featurePermissions: new Map(),
      } as unknown as Parameters<typeof config.canUseWidget>[0],
      'nope'
    );
    expect(result.ok).toBe(false);
    expect(v.hasWidgetSchema('clock')).toBe(true);
  });
});
