import path from 'node:path';
import type { Plugin } from 'vite';

export interface BundleSource {
  path: string;
  jsonKeys?: string[];
}

export function createBundleSources(repoRoot: string) {
  const keysByPath = new Map<string, Set<string>>();

  const add = (id: string, keys: readonly string[] = []) => {
    const file = path
      .relative(repoRoot, id.split('?')[0])
      .split(path.sep)
      .join('/');
    const known = keysByPath.get(file) ?? new Set<string>();
    for (const key of keys) known.add(key);
    keysByPath.set(file, known);
  };

  const plugin: Plugin = {
    name: 'spart-bundle-sources',
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        for (const [id, module] of Object.entries(output.modules)) {
          if (!path.isAbsolute(id) || id.includes('/node_modules/')) continue;
          if (module.renderedLength > 0)
            add(id, id.endsWith('.json') ? module.renderedExports : []);
        }
      }
    },
  };

  const list = (): BundleSource[] =>
    [...keysByPath]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([file, keys]) =>
        keys.size ? { path: file, jsonKeys: [...keys].sort() } : { path: file }
      );

  return { add, plugin, list };
}
