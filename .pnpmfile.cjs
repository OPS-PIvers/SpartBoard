// typescript-eslint still loads the TypeScript 6 API, so only it gets version 6; the repo itself is on 7.
// Delete this file once typescript-eslint runs without it: https://github.com/typescript-eslint/typescript-eslint/issues/13496
const LINTER = /^(typescript-eslint|@typescript-eslint\/.+|ts-api-utils)$/;
module.exports = {
  hooks: {
    readPackage(pkg) {
      if (LINTER.test(pkg.name) && pkg.peerDependencies?.typescript) {
        delete pkg.peerDependencies.typescript;
        pkg.dependencies = { ...pkg.dependencies, typescript: '~6.0.3' };
      }
      return pkg;
    },
  },
};
