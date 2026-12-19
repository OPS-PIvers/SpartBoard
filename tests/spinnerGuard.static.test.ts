import { runLineCountGuard } from './helpers/lineCountGuard';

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
