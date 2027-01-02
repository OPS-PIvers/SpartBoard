// typescript-eslint still loads the TypeScript 6 API, so only it gets version 6; the repo itself is on 7.
// Delete that part once typescript-eslint runs without it: https://github.com/typescript-eslint/typescript-eslint/issues/13496
// Background removal is built for exactly this onnxruntime, and the app also has a newer one for speech.
// pnpm 12 ignores an override on a peer, so the version is a real dependency here.
const BACKGROUND_REMOVAL = '@imgly/background-removal';
const BACKGROUND_REMOVAL_ONNX = '1.21.0';
const LINTER = /^(typescript-eslint|@typescript-eslint\/.+|ts-api-utils)$/;
module.exports = {
  hooks: {
    readPackage(pkg) {
      if (LINTER.test(pkg.name) && pkg.peerDependencies?.typescript) {
        delete pkg.peerDependencies.typescript;
        pkg.dependencies = { ...pkg.dependencies, typescript: '~6.0.3' };
      }
      if (pkg.name === BACKGROUND_REMOVAL) {
        delete pkg.peerDependencies?.['onnxruntime-web'];
        pkg.dependencies = {
          ...pkg.dependencies,
          'onnxruntime-web': BACKGROUND_REMOVAL_ONNX,
        };
      }
      return pkg;
    },
  },
};
