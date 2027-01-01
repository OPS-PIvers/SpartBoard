import { describe, expect, it } from 'vitest';
import {
  moduleProblems,
  newModule,
  parseModule,
  requirementAllowed,
} from '@/config/professionalLearningModules';

describe('parseModule', () => {
  it("keeps a score Part's attempt cap and wait in range", () => {
    const m = parseModule('m9', {
      parts: [
        {
          id: 'q',
          kind: 'quiz',
          itemId: 'x',
          requirement: {
            kind: 'score',
            minPercent: 80,
            maxAttempts: 40,
            waitHours: 0,
          },
        },
      ],
    });
    expect(m.parts[0].requirement).toEqual({
      kind: 'score',
      minPercent: 80,
      maxAttempts: 10,
    });
  });

  it('keeps a well-formed module', () => {
    const m = parseModule('m1', {
      ownerEmail: 'Author@orono.k12.mn.us',
      ownerName: 'Pat Author',
      title: '  Mandated reporter  ',
      objective: 'Know when to report.',
      hours: 1.3,
      minMinutes: 45,
      category: 'C',
      topics: ['suicide', 'suicide', 'nope'],
      format: 'mixed',
      positionIds: ['teacher', '', 'para'],
      buildingLevels: ['elementary', 'secondary'],
      tags: ['Safety', ' Safety '],
      parts: [
        {
          id: 'a',
          kind: 'quiz',
          title: 'Check',
          itemId: 'q1',
          requirement: { kind: 'score', minPercent: 80 },
        },
        { id: 'b', kind: 'link', title: 'Read', url: 'https://x.org' },
      ],
      status: 'published',
      version: 3,
      createdAt: 10,
      updatedAt: 20,
    });
    expect(m).toMatchObject({
      id: 'm1',
      ownerEmail: 'author@orono.k12.mn.us',
      title: 'Mandated reporter',
      hours: 1.25,
      category: 'C',
      topics: ['suicide'],
      format: 'mixed',
      positionIds: ['teacher', 'para'],
      buildingLevels: ['elementary'],
      tags: ['Safety'],
      status: 'published',
      version: 3,
    });
    expect(m.parts).toEqual([
      {
        id: 'a',
        kind: 'quiz',
        title: 'Check',
        itemId: 'q1',
        requirement: { kind: 'score', minPercent: 80 },
      },
      {
        id: 'b',
        kind: 'link',
        title: 'Read',
        url: 'https://x.org',
        requirement: { kind: 'none' },
      },
    ]);
  });

  it('resets what is malformed', () => {
    const m = parseModule('m2', {
      hours: 'lots',
      category: 'Z',
      format: 'radio',
      status: 'live',
      parts: [
        { id: 'a', kind: 'essay' },
        {
          id: 'b',
          kind: 'link',
          requirement: { kind: 'score', minPercent: 50 },
        },
        { id: 'b', kind: 'upload' },
        { kind: 'quiz' },
      ],
    });
    expect(m).toMatchObject({
      hours: 0,
      category: '',
      format: 'online',
      status: 'draft',
      version: 1,
    });
    expect(m.parts).toEqual([
      { id: 'b', kind: 'link', title: '', requirement: { kind: 'none' } },
    ]);
  });

  it('reads a missing doc as an empty draft', () => {
    expect(parseModule('m3', undefined)).toMatchObject({
      id: 'm3',
      title: '',
      parts: [],
      status: 'draft',
    });
  });
});

describe('requirementAllowed', () => {
  it('offers a score only where a Part saves one', () => {
    expect(requirementAllowed('quiz', { kind: 'score', minPercent: 80 })).toBe(
      true
    );
    expect(
      requirementAllowed('guided-learning', { kind: 'score', minPercent: 80 })
    ).toBe(false);
    expect(requirementAllowed('link', { kind: 'submit' })).toBe(false);
    expect(requirementAllowed('reflection', { kind: 'submit' })).toBe(true);
    expect(requirementAllowed('upload', { kind: 'none' })).toBe(true);
  });
});

describe('moduleProblems', () => {
  it('names what is missing, Part by Part', () => {
    const m = {
      ...newModule('m', 'a@orono.k12.mn.us', 'A', 1),
      hours: 0,
      parts: [
        {
          id: '1',
          kind: 'quiz' as const,
          title: '',
          requirement: { kind: 'none' as const },
        },
        {
          id: '2',
          kind: 'link' as const,
          title: '',
          url: 'http://x.org',
          requirement: { kind: 'none' as const },
        },
        {
          id: '3',
          kind: 'reflection' as const,
          title: '',
          requirement: { kind: 'none' as const },
        },
      ],
    };
    expect(moduleProblems(m)).toEqual([
      'Add a title.',
      'Set the hours.',
      'Part 1 needs an activity.',
      'Part 2 needs a link that starts with https://.',
      'Part 3 needs a prompt.',
    ]);
  });

  it('asks for at least one statement and no empty ones on a Feedback form', () => {
    const withStatements = (texts: string[]) =>
      moduleProblems({
        ...newModule('m', 'a@orono.k12.mn.us', 'A', 1),
        title: 'Data privacy',
        parts: [
          {
            id: '1',
            kind: 'feedback' as const,
            title: '',
            statements: texts.map((text, i) => ({ id: `s${i}`, text })),
            requirement: { kind: 'submit' as const },
          },
        ],
      });
    expect(withStatements([])).toEqual(['Part 1 needs a statement.']);
    expect(withStatements([' '])).toEqual(['Part 1 needs a statement.']);
    expect(withStatements(['Useful', ''])).toEqual([
      'Part 1 has an empty statement.',
    ]);
    expect(withStatements(['Useful'])).toEqual([]);
  });

  it('passes a complete module', () => {
    const m = {
      ...newModule('m', 'a@orono.k12.mn.us', 'A', 1),
      title: 'Data privacy',
    };
    expect(moduleProblems(m)).toEqual([]);
  });
});

describe('Assign to staff modules', () => {
  it('keeps the staff link mark through a parse, so an edit keeps it', () => {
    expect(parseModule('m', { staffLink: true }).staffLink).toBe(true);
    expect('staffLink' in parseModule('m', {})).toBe(false);
  });
});
