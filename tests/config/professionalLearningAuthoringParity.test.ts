import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_PART_KINDS,
  BUILDING_LEVELS,
  MANDATORY_TOPICS,
  MAX_RATING,
  MAX_STATEMENTS,
  MAX_STATEMENT_TEXT,
  MODULE_FORMATS,
  PELSB_CATEGORIES,
  REQUIREMENT_OPTIONS,
  STAFF_PART_KINDS,
  moduleProblems,
  parseModule,
  type LearningModule,
} from '@/config/professionalLearningModules';
import {
  orderNodes,
  parsePath,
  pathDoc,
  pathProblems,
} from '@/config/professionalLearningPaths';
import * as server from '@/functions/src/plProgressLogic';
import {
  PL_ACTIVITY_KINDS,
  PL_CATEGORIES,
  PL_FORMATS,
  PL_LEVELS,
  PL_PART_KINDS,
  PL_REQUIREMENTS,
  PL_TOPICS,
  buildDetails,
  buildNodes,
  buildParts,
  orderNodes as serverOrder,
  type StepModule,
} from '@/functions/src/plAuthoring';

const config = {
  positions: [{ id: 'teacher', name: 'Teacher' }],
  tags: ['Behavior'],
};

let seq = 0;
const newId = () => `id${(seq += 1)}`;

describe('connector authoring matches the client', () => {
  it('uses the same choices', () => {
    expect(PL_CATEGORIES).toEqual(PELSB_CATEGORIES.map((c) => c.id));
    expect(PL_TOPICS).toEqual(MANDATORY_TOPICS.map((t) => t.id));
    expect(PL_FORMATS).toEqual(MODULE_FORMATS.map((f) => f.id));
    expect(PL_LEVELS).toEqual(BUILDING_LEVELS.map((b) => b.id));
    expect(PL_ACTIVITY_KINDS).toEqual(ACTIVITY_PART_KINDS);
    expect(PL_PART_KINDS).toEqual([
      ...ACTIVITY_PART_KINDS,
      ...STAFF_PART_KINDS,
    ]);
    for (const kind of PL_PART_KINDS) {
      const on = REQUIREMENT_OPTIONS[kind];
      expect(PL_REQUIREMENTS[kind]).toEqual([
        'none',
        ...(['view', 'submit', 'score'] as const).filter((k) => on[k]),
      ]);
    }
  });

  it('builds a module the client reads back unchanged and can save', () => {
    const details = buildDetails(
      {
        title: ' Trauma-informed classrooms ',
        objective: 'Spot the signs.',
        category: 'C',
        topics: ['mental-health'],
        format: 'mixed',
        position_ids: ['teacher'],
        building_levels: ['middle'],
        tags: ['Behavior'],
        catalog: true,
      },
      config
    );
    const parts = buildParts(
      [
        {
          kind: 'video-activity',
          title: 'Watch',
          item_id: 'v1',
          requirement: { kind: 'score', min_percent: 70 },
        },
        { kind: 'link', title: 'Read', url: 'https://example.org/a' },
        {
          kind: 'upload',
          title: 'Plan',
          prompt: 'Upload your plan.',
          requirement: { kind: 'submit' },
        },
        {
          kind: 'feedback',
          title: 'Feedback',
          statements: [{ text: ' I can use this. ' }, { text: 'Good pace.' }],
          requirement: { kind: 'submit' },
        },
      ],
      [],
      newId
    );
    expect([...details.problems, ...parts.problems]).toEqual([]);
    const doc = {
      ownerEmail: 'ada@orono.k12.mn.us',
      ownerName: 'Ada',
      ...details.fields,
      hours: 1.5,
      minMinutes: 30,
      parts: parts.parts,
      status: 'draft',
      version: 1,
      createdAt: 5,
      updatedAt: 5,
    };
    const parsed = parseModule('m1', doc);
    expect(parsed).toEqual({ id: 'm1', ...doc });
    expect(moduleProblems(parsed)).toEqual([]);
  });

  it('keeps statement ids through an edit and refuses an empty Feedback form', () => {
    const form = (
      statements: { id?: string; text: string }[],
      id?: string
    ) => ({
      id,
      kind: 'feedback' as const,
      title: 'Feedback',
      statements,
    });
    const first = buildParts([form([{ text: 'Useful' }])], [], newId).parts;
    const kept = first[0].statements?.[0].id;
    const edited = buildParts(
      [form([{ text: 'New' }, { id: kept, text: 'Very useful' }], first[0].id)],
      first,
      newId
    ).parts;
    expect(edited[0].statements?.[1]).toEqual({
      id: kept,
      text: 'Very useful',
    });
    expect(edited[0].statements?.[0].id).not.toBe(kept);
    expect(buildParts([form([{ text: ' ' }])], [], newId).problems).toEqual([
      'Part 1 needs a statement.',
    ]);
  });

  it('uses the same Feedback form limits', () => {
    expect([MAX_STATEMENTS, MAX_STATEMENT_TEXT, MAX_RATING]).toEqual([
      server.MAX_STATEMENTS,
      server.MAX_STATEMENT_TEXT,
      server.MAX_RATING,
    ]);
  });

  it('builds a path the client reads back unchanged, in route order, with no problems', () => {
    const mod = (id: string, extra: Partial<LearningModule> = {}) =>
      parseModule(id, {
        ownerEmail: 'ada@orono.k12.mn.us',
        title: id,
        hours: 1,
        status: 'published',
        ...extra,
      });
    const scored = mod('intro', {
      parts: [
        {
          id: 'p1',
          kind: 'quiz',
          title: 'Check',
          itemId: 'q1',
          requirement: { kind: 'score', minPercent: 80 },
        },
      ],
    });
    const clientModules = new Map(
      [scored, mod('review'), mod('roles'), mod('para'), mod('wrap')].map(
        (m) => [m.id, m]
      )
    );
    const stepModules = new Map<string, StepModule>(
      [...clientModules].map(([id, m]) => [
        id,
        { title: m.title, isPath: false, editable: true, parts: m.parts },
      ])
    );
    const built = buildNodes(
      [
        {
          module_id: 'intro',
          then: {
            kind: 'score',
            part_id: 'p1',
            min_percent: 80,
            score_at_least_to: 'roles',
            score_below_to: 'review',
          },
        },
        { module_id: 'review', then: { kind: 'continue', to: 'roles' } },
        {
          module_id: 'roles',
          then: {
            kind: 'position',
            routes: [{ position_ids: ['teacher'], to: 'wrap' }],
            everyone_else_to: 'para',
          },
        },
        { module_id: 'wrap' },
        {
          module_id: 'para',
          then: {
            kind: 'building_level',
            routes: [{ building_levels: ['high'], to: 'finish' }],
            everyone_else_to: 'finish',
          },
        },
      ],
      [],
      stepModules,
      config,
      newId
    );
    expect(built.problems).toEqual([]);
    const details = buildDetails({ title: 'Onboarding' }, config).fields;
    const doc = {
      type: 'path',
      ownerEmail: 'ada@orono.k12.mn.us',
      ownerName: 'Ada',
      ...details,
      hours: 0,
      nodes: built.nodes,
      moduleIds: [...new Set(built.nodes.map((n) => n.moduleId))],
      status: 'draft',
      version: 1,
      createdAt: 5,
      updatedAt: 5,
    };
    const parsed = parsePath('p1', doc);
    expect(pathDoc(parsed)).toEqual(doc);
    expect(pathProblems(parsed, clientModules)).toEqual([]);
    expect(orderNodes(parsed.nodes)).toEqual(parsed.nodes);
    expect(serverOrder(parsed.nodes)).toEqual(orderNodes(parsed.nodes));
  });
});
