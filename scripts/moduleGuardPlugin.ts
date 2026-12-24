import path from 'path';
import type { Plugin } from 'vite';

export const moduleGuardPlugin = (source: string, guard: string): Plugin => ({
  name: `module-guard:${source}`,
  enforce: 'pre',
  resolveId(id, importer) {
    if (id !== source || !importer) return null;
    const from = importer.split(String.fromCharCode(92)).join('/');
    if (from.includes('/node_modules/')) return null;
    if (path.resolve(importer.split('?')[0]) === guard) return null;
    return guard;
  },
});

export const firebaseModuleGuards = (root: string): Plugin[] => [
  moduleGuardPlugin(
    'firebase/firestore',
    path.resolve(root, 'utils/firestoreViewAsGuard.ts')
  ),
  moduleGuardPlugin(
    'firebase/functions',
    path.resolve(root, 'utils/callableErrorMessages.ts')
  ),
];
