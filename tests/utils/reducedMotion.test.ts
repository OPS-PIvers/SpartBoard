import { describe, it, expect } from 'vitest';
import tailwindConfig from '@/tailwind.config.js';

type AddBaseStyles = Record<string, Record<string, Record<string, string>>>;

const REDUCE_MEDIA = '@media (prefers-reduced-motion: reduce)';

function collectReducedMotionStyles(): AddBaseStyles {
  for (const p of tailwindConfig.plugins ?? []) {
    const handler = (
      p as { handler?: (api: { addBase: (s: AddBaseStyles) => void }) => void }
    ).handler;
    if (typeof handler !== 'function') continue;
    const captured: AddBaseStyles = {};
    try {
      handler({
        addBase: (styles) => {
          Object.assign(captured, styles);
        },
      });
    } catch {
      continue;
    }
    if (captured[REDUCE_MEDIA]) return captured;
  }
  return {};
}

describe('global prefers-reduced-motion handling', () => {
  it('registers a prefers-reduced-motion: reduce base rule', () => {
    const styles = collectReducedMotionStyles();
    expect(styles[REDUCE_MEDIA]).toBeDefined();
  });

  it('disables decorative / looping animations', () => {
    const styles = collectReducedMotionStyles();
    const selector = Object.keys(styles[REDUCE_MEDIA])[0];
    const decl = styles[REDUCE_MEDIA][selector];

    for (const cls of [
      'animate-spin-slow',
      'animate-pulse',
      'animate-ping',
      'animate-bounce',
      'animate-jiggle',
      'animate-shimmer',
      'animate-marquee',
      'animate-gl-pulse-reminder',
    ]) {
      expect(selector).toContain(`.${cls}`);
    }
    expect(decl.animation).toBe('none !important');
  });

  it('preserves urgency signals and functional/entrance animations', () => {
    const styles = collectReducedMotionStyles();
    const selector = Object.keys(styles[REDUCE_MEDIA])[0];

    expect(selector).not.toContain('.animate-in');
    expect(selector).not.toContain('.animate-fade-in');

    const selectorClasses = selector.split(',').map((s) => s.trim());
    expect(selectorClasses).not.toContain('.animate-spin');
    expect(selectorClasses).toContain('.animate-spin-slow');
  });

  it('covers every looping keyframe animation defined in the theme', () => {
    const animations = tailwindConfig.theme?.extend?.animation ?? {};
    const looping = Object.entries(animations)
      .filter(
        ([, value]) => typeof value === 'string' && value.includes('infinite')
      )
      .map(([name]) => `animate-${name}`);

    const styles = collectReducedMotionStyles();
    const selector = Object.keys(styles[REDUCE_MEDIA])[0];
    for (const cls of looping) {
      expect(selector).toContain(`.${cls}`);
    }
  });
});
