import { runLineCountGuard } from './helpers/lineCountGuard';

const RAIL_TAG = /<(nav|aside)\b/;
const DIV_TAG = /<div\b/;
const DIVIDER = /\bborder-r\b/;
const RAIL_WIDTH =
  /\b(?:md:|lg:|min-\[\d+px\]:)?w-(?:4[48]|5[26]|6[04]|72|\[\d+px\]|\[calc)/;

const tagText = (lines: string[], index: number): string => {
  const out: string[] = [];
  for (let i = index; i < Math.min(lines.length, index + 8); i += 1) {
    out.push(lines[i]);
    if (/(?<!=)>\s*$|\/>\s*$/.test(lines[i]) && i > index) break;
  }
  return out.join(' ');
};

runLineCountGuard({
  name: 'page rail guard',
  baseline: 'tests/fixtures/pageRailGuardBaseline.json',
  envVar: 'PAGE_RAIL_GUARD_WRITE_BASELINE',
  skip: [
    'components/common/PageNavRail.tsx',
    'components/common/EditorTabs.tsx',
    'components/common/PageSkeleton.tsx',
    'components/dev',
  ],
  matches: (line, _src, index, lines) =>
    /\bvariant="side"/.test(line) ||
    (RAIL_TAG.test(line) &&
      (DIVIDER.test(tagText(lines, index)) ||
        RAIL_WIDTH.test(tagText(lines, index)))) ||
    (DIV_TAG.test(line) &&
      DIVIDER.test(tagText(lines, index)) &&
      RAIL_WIDTH.test(tagText(lines, index))),
  allow: 'allow-rail:',
  advice:
    'a page sidebar is PageNavRail with PageNavButton rows from components/common/PageNavRail',
});
