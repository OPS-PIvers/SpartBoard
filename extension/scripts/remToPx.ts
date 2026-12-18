import type { PluginCreator } from 'postcss';

const REM = /(-?\d*\.?\d+)rem\b/g;

export const remToPx: PluginCreator<void> = () => ({
  postcssPlugin: 'spart-rem-to-px',
  Declaration(decl) {
    if (decl.value.includes('rem')) {
      decl.value = decl.value.replace(
        REM,
        (_, n: string) => `${Math.round(Number(n) * 16 * 1000) / 1000}px`
      );
    }
  },
});
remToPx.postcss = true;
