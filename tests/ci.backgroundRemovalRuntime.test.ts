import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

interface Manifest {
  version: string;
  peerDependencies?: Record<string, string>;
}

const readManifest = (folder: string): Manifest =>
  JSON.parse(
    readFileSync(path.join(folder, 'package.json'), 'utf8')
  ) as Manifest;

describe('background removal runtime', () => {
  it('installs the exact onnxruntime version the library asks for', () => {
    const library = realpathSync('node_modules/@imgly/background-removal');
    const wanted = readManifest(library).peerDependencies?.['onnxruntime-web'];
    const installed = readManifest(
      path.join(library, '..', '..', 'onnxruntime-web')
    ).version;

    expect(wanted).toBeDefined();
    expect(installed).toBe(wanted);
  });
});
