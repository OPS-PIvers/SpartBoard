import { runLineCountGuard } from './helpers/lineCountGuard';

// Fails on a new hand-built anchored panel; use Popover from components/common (or OverflowMenu for a menu).
const ANCHORED_INLINE =
  /absolute[^"\n]*(top-full|bottom-full|mt-|right-0|left-0)/;

runLineCountGuard({
  name: 'popover guard',
  baseline: 'tests/fixtures/popoverGuardBaseline.json',
  envVar: 'POPOVER_GUARD_WRITE_BASELINE',
  skip: [
    'components/common/Popover.tsx',
    'components/common/OverflowMenu.tsx',
    'components/dev',
    'components/playground',
  ],
  matches: (line, src) =>
    (line.includes('createPortal(') && src.includes('getBoundingClientRect')) ||
    (/role=(?:"dialog"|\{['"]dialog['"]\})/.test(line) &&
      !src.includes('createPortal') &&
      ANCHORED_INLINE.test(src)),
  allow: 'allow-popover:',
  advice: 'use Popover from components/common/Popover',
});
