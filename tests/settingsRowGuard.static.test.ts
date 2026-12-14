import { runLineCountGuard } from './helpers/lineCountGuard';

// Fails on a new Toggle placed by hand or a hand-built radio group; use SettingsRow, ToggleRow or SegmentedControl.
const SKIP = ['components/common', 'components/dev', 'components/playground'];

runLineCountGuard({
  name: 'settings row guard: switches',
  baseline: 'tests/fixtures/settingsRowToggleBaseline.json',
  envVar: 'SETTINGS_ROW_GUARD_WRITE_BASELINE',
  skip: SKIP,
  matches: (line) => /<Toggle\b(?!Row)/.test(line),
  allow: 'allow-toggle:',
  advice: 'use SettingsRow toggle={...} or ToggleRow',
});

runLineCountGuard({
  name: 'settings row guard: choice groups',
  baseline: 'tests/fixtures/settingsRowChoiceBaseline.json',
  envVar: 'SETTINGS_ROW_GUARD_WRITE_BASELINE',
  skip: SKIP,
  matches: (line) => /role=(?:"radiogroup"|\{['"]radiogroup['"]\})/.test(line),
  allow: 'allow-radiogroup:',
  advice: 'use SettingsRow choice={...} or SegmentedControl role="radiogroup"',
});
