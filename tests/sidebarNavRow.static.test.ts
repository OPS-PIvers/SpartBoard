import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const MENU_FILES = [
  'components/layout/sidebar/Sidebar.tsx',
  'components/layout/sidebar/SidebarGettingStarted.tsx',
];

describe('sidebar main menu rows', () => {
  it.each(MENU_FILES)('%s draws no icon tile of its own', (path) => {
    const source = readFileSync(path, 'utf8');
    expect(source).not.toMatch(/w-8 h-8 rounded-lg/);
    expect(source).not.toMatch(/<ChevronRight\b/);
  });
});
