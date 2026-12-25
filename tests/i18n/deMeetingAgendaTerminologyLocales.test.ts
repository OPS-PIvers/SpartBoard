import { describe, it, expect } from 'vitest';
import de from '@/locales/de.json';

function getLeaf(root: unknown, path: string): string | undefined {
  let node: unknown = root;
  for (const segment of path.split('.')) {
    if (node == null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[segment];
  }
  return typeof node === 'string' ? node : undefined;
}

const NOTES_KEY = 'plcDashboard.notes.meeting.agenda';
const RECORD_KEY = 'plcDashboard.meeting.record.agenda';

describe('DE locale — "Agenda"/"Tagesordnung" terminology drift fixed', () => {
  it('de.plcDashboard.notes.meeting.agenda matches de.plcDashboard.meeting.record.agenda', () => {
    expect(getLeaf(de, NOTES_KEY)).toBe(getLeaf(de, RECORD_KEY));
  });

  it('de.plcDashboard.notes.meeting.agenda is "Tagesordnung", not the English loanword "Agenda"', () => {
    expect(getLeaf(de, NOTES_KEY)).toBe('Tagesordnung');
  });
});
