import { describe, expect, it } from 'vitest';
import type { WritingAssignmentDefinition } from '@/types';
import { normalizeWritingAssignment } from '@/utils/writingAssignments';
import {
  normalizeWriting,
  type WritingDoc,
} from '@/functions/src/mcp/writingTools';

const rubric = {
  id: 'r1',
  title: 'Claim',
  criteria: [
    {
      id: 'c1',
      name: 'Claim',
      levels: [
        { id: 'l1', label: 'Missing', points: 0 },
        { id: 'l2', label: 'Clear', points: 4 },
      ],
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

const samples: WritingAssignmentDefinition[] = [
  {
    id: 'a',
    title: '  Persuasive essay ',
    prompt: '**Argue** a claim.',
    stimuli: [
      { id: 's1', type: 'text', url: '', text: 'Passage', label: 'Article' },
      { id: 's2', type: 'pdf', url: 'https://x.test/a.pdf', label: 'PDF' },
    ],
    minWords: 200.7,
    maxWords: 400,
    enforceWordLimit: true,
    grading: { mode: 'points', points: 4000 },
    folderId: 'f1',
    order: 2,
    createdAt: 10,
    updatedAt: 10,
    archivedAt: null,
  },
  {
    id: 'b',
    title: '   ',
    prompt: '',
    minWords: 500,
    maxWords: 100,
    enforceWordLimit: true,
    grading: { mode: 'rubric', rubricId: '', rubricSnapshot: rubric },
    createdAt: 20,
    updatedAt: 20,
  },
  {
    id: 'c',
    title: 'Journal',
    prompt: 'Write about your weekend.',
    stimuli: Array.from({ length: 12 }, (_, i) => ({
      id: `t${i}`,
      type: 'text' as const,
      url: '',
      text: `Text ${i}`,
      label: `Source ${i}`,
    })),
    maxWords: 0,
    enforceWordLimit: true,
    grading: { mode: 'ungraded' },
    createdAt: 30,
    updatedAt: 30,
    archivedAt: 40,
  },
];

describe('connector Writing normalize matches the client', () => {
  it.each(samples)('matches for $id', (sample) => {
    expect(normalizeWriting(sample as WritingDoc, 99)).toEqual(
      normalizeWritingAssignment(sample, 99)
    );
  });
});
