import { runLineCountGuard } from './helpers/lineCountGuard';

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

const openTag = (lines: string[], index: number) => {
  for (let i = index; i >= 0; i -= 1) {
    const m = /<([A-Za-z][\w.]*)/.exec(lines[i]);
    if (m) return m[1];
  }
  return '';
};

runLineCountGuard({
  name: 'settings row guard: choice groups',
  baseline: 'tests/fixtures/settingsRowChoiceBaseline.json',
  envVar: 'SETTINGS_ROW_GUARD_WRITE_BASELINE',
  skip: SKIP,
  matches: (line, _src, index, lines) =>
    /role=(?:"radiogroup"|\{['"]radiogroup['"]\})/.test(line) &&
    openTag(lines, index) !== 'SegmentedControl',
  allow: 'allow-radiogroup:',
  advice: 'use SettingsRow choice={...} or SegmentedControl role="radiogroup"',
});
