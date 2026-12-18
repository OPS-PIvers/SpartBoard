import { describe, expect, it } from 'vitest';
import type { BuildingType } from '@/types/organization';
import {
  walkPath as clientWalk,
  type PathNode,
  type WalkModuleFacts,
} from '@/config/professionalLearningPaths';
import { walkPath as serverWalk } from '@/functions/src/plPathLogic';

const nodes: PathNode[] = [
  {
    id: 'a',
    moduleId: 'intro',
    next: {
      kind: 'score',
      partId: 'check',
      minPercent: 80,
      pass: 'c',
      otherwise: 'b',
    },
  },
  { id: 'b', moduleId: 'review', next: { kind: 'go', to: 'c' } },
  {
    id: 'c',
    moduleId: 'roles',
    next: {
      kind: 'position',
      branches: [{ ids: ['para'], to: 'd' }],
      otherwise: 'e',
    },
  },
  {
    id: 'd',
    moduleId: 'para',
    next: {
      kind: 'level',
      branches: [{ ids: ['high'], to: '' }],
      otherwise: 'e',
    },
  },
  { id: 'e', moduleId: 'wrap', next: { kind: 'go', to: '' } },
];

interface Case {
  name: string;
  done: string[];
  scores: Record<string, number>;
  position: string;
  levels: BuildingType[];
}

const cases: Case[] = [
  { name: 'nothing done', done: [], scores: {}, position: '', levels: [] },
  {
    name: 'passed the score',
    done: ['intro', 'roles', 'wrap'],
    scores: { check: 90 },
    position: 'teacher',
    levels: [],
  },
  {
    name: 'missed the score',
    done: ['intro', 'review'],
    scores: { check: 50 },
    position: 'teacher',
    levels: [],
  },
  {
    name: 'no score takes Otherwise',
    done: ['intro'],
    scores: {},
    position: '',
    levels: [],
  },
  {
    name: 'para at a high school',
    done: ['intro', 'roles', 'para'],
    scores: { check: 80 },
    position: 'para',
    levels: ['high'],
  },
  {
    name: 'para elsewhere',
    done: ['intro', 'roles', 'para'],
    scores: { check: 80 },
    position: 'para',
    levels: ['middle'],
  },
];

describe('path walk parity', () => {
  it.each(cases)('client and server agree: $name', (c) => {
    const facts = (id: string): WalkModuleFacts => ({
      completed: c.done.includes(id),
      scores: id === 'intro' ? c.scores : {},
    });
    const me = { positionId: c.position, buildingLevels: c.levels };
    expect(serverWalk(nodes, facts, me)).toEqual(clientWalk(nodes, facts, me));
  });
});
