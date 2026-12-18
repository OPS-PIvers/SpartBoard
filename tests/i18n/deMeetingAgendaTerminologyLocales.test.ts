import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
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

describe('EN locale — both agenda keys represent the same concept', () => {
  it('en.plcDashboard.notes.meeting.agenda and en.plcDashboard.meeting.record.agenda are both "Agenda"', () => {
    expect(getLeaf(en, NOTES_KEY)).toBe('Agenda');
    expect(getLeaf(en, RECORD_KEY)).toBe('Agenda');
  });
});

describe('DE locale — "Agenda"/"Tagesordnung" terminology drift fixed', () => {
  it('de.plcDashboard.notes.meeting.agenda matches de.plcDashboard.meeting.record.agenda', () => {
    expect(getLeaf(de, NOTES_KEY)).toBe(getLeaf(de, RECORD_KEY));
  });

  it('de.plcDashboard.notes.meeting.agenda is "Tagesordnung", not the English loanword "Agenda"', () => {
    expect(getLeaf(de, NOTES_KEY)).toBe('Tagesordnung');
  });

  it('de.plcDashboard.meeting.record.agenda stays "Tagesordnung"', () => {
    expect(getLeaf(de, RECORD_KEY)).toBe('Tagesordnung');
  });
});
