import { runLineCountGuard } from './helpers/lineCountGuard';

// Fails on a new hand-made spinner; use Spinner (size, tone, layout="block") from components/common.
runLineCountGuard({
  name: 'spinner guard',
  baseline: 'tests/fixtures/spinnerGuardBaseline.json',
  envVar: 'SPINNER_GUARD_WRITE_BASELINE',
  skip: [
    'components/common/Spinner.tsx',
    'components/dev',
    'components/playground',
  ],
  matches: (line) => /\banimate-spin\b/.test(line),
  allow: 'allow-spin:',
  advice: 'use Spinner from components/common/Spinner',
});
