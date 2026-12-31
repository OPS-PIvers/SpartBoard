import { describe, expect, it } from 'vitest';
import { noteHeadings, splitNoteSections } from './noteSections';

describe('noteSections', () => {
  it('splits at ## headings and keeps text before the first one', () => {
    const sections = splitNoteSections(
      'Intro\n\n## Agenda\n- a\n\n## Decisions\n'
    );
    expect(sections).toEqual([
      { heading: null, content: 'Intro' },
      { heading: 'Agenda', content: '- a' },
      { heading: 'Decisions', content: '' },
    ]);
  });

  it('ignores headings inside code fences', () => {
    const body = '## A\n```\n## not a heading\n```\n## B\n';
    expect(noteHeadings(body)).toEqual(['A', 'B']);
  });
});
