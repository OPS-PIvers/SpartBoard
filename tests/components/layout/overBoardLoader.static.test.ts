import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync('components/layout/TeacherApp.tsx', 'utf8');

describe('pages opened over the board', () => {
  it('show a loader that covers the board instead of one laid out below it', () => {
    const afterBoard = source.slice(source.indexOf('<DashboardView />'));
    expect(afterBoard).toContain('fallback={<OverBoardLoader />}');
    expect(afterBoard).not.toContain('fallback={<FullPageLoader />}');
    expect(source).toMatch(
      /OverBoardLoader = \(\) => \(\s*<PageLoader className="fixed inset-0 z-modal/
    );
  });
});
