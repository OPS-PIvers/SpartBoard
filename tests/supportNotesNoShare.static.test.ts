import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// A note file is never shared (CASELOAD_REDESIGN.md C15, C16): readers get the text through a function.
const FILES = [
  'functions/src/supportStaff/notes.ts',
  'functions/src/supportStaff/notesCallables.ts',
  'utils/supportStaff/notes.ts',
  'hooks/supportStaff/useSupportNotes.ts',
  'components/supportStaff/notes/NotesTab.tsx',
];

const read = (file: string) =>
  readFileSync(resolve(__dirname, '..', file), 'utf8');

describe('Support notes never share the Drive file', () => {
  it.each(FILES)('%s creates no Drive permission', (file) => {
    expect(read(file)).not.toMatch(
      /\/permissions|makePublic|shareFile|anyoneWithLink|['"]anyone['"]/
    );
  });

  it('the function only reads from Drive', () => {
    const src = read('functions/src/supportStaff/notesCallables.ts');
    expect(src.match(/\bfetch\(/g)).toHaveLength(1);
    expect(src).not.toMatch(/method:\s*['"](POST|PATCH|PUT|DELETE)['"]/);
  });
});
