import { runLineCountGuard } from './helpers/lineCountGuard';

// Fails on a new hand-styled native <select>; use Select from components/common (shared-components-2).
runLineCountGuard({
  name: 'native select guard',
  baseline: 'tests/fixtures/nativeSelectGuardBaseline.json',
  envVar: 'SELECT_GUARD_WRITE_BASELINE',
  skip: [
    'components/common/Select.tsx',
    'components/dev',
    'components/playground',
  ],
  matches: (line) => /<select\b/.test(line),
  allow: 'allow-select:',
  advice: 'use Select from components/common/Select',
});
