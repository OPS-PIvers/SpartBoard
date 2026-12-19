import type { PluginCreator } from 'postcss';

const FALLBACK = /-webkit-hyphens:\s*none/;

export const propertyDefaults: PluginCreator<void> = () => ({
  postcssPlugin: 'spart-property-defaults',
  AtRule: {
    supports(rule) {
      if (FALLBACK.test(rule.params)) rule.replaceWith(rule.nodes ?? []);
    },
  },
});
propertyDefaults.postcss = true;
