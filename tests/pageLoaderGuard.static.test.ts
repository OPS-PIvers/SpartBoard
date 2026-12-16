import { runLineCountGuard } from './helpers/lineCountGuard';

// Fails on a new full-window spinner; use PageLoader (whole window) or PageSkeleton (content under a header) from components/common.
const FULL_WINDOW = /\b(h-screen|min-h-screen|h-dvh)\b/;
const SPIN = /<Spinner\b|<Loader2\b|\banimate-spin\b/;

runLineCountGuard({
  name: 'page loader guard',
  baseline: 'tests/fixtures/pageLoaderGuardBaseline.json',
  envVar: 'PAGE_LOADER_GUARD_WRITE_BASELINE',
  skip: [
    'components/common/PageLoader.tsx',
    'components/common/PageSkeleton.tsx',
    'components/dev',
    'components/playground',
  ],
  matches: (line, _src, index, lines) =>
    FULL_WINDOW.test(line) &&
    lines.slice(index + 1, index + 4).some((l) => SPIN.test(l)),
  allow: 'allow-page-spinner:',
  advice:
    'use PageLoader for a whole-window load or PageSkeleton for content under a page header',
});
