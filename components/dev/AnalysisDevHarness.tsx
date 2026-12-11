// Analysis page on fixture data at /analysis-dev (auth-bypass builds only), for layout checks.

import React, { useMemo, useState } from 'react';
import type { ClassRoster, Student } from '@/types';
import {
  DEFAULT_GRADEBOOK_SETTINGS,
  DEFAULT_PROFICIENCY_SCALE,
  type CourseProficiency,
  type GradebookKind,
  type GradeIndexRow,
} from '@/utils/gradebook/gradebookCore';
import {
  AnalysisPage,
  type AnalysisProficiency,
} from '@/components/analysis/AnalysisRouteHost';
import { courseProficiencyFor } from '@/utils/analysis/courseProficiency';
import type { AnalysisSource } from '@/hooks/analysis/useAnalysisSource';
import type { GradebookRostersState } from '@/hooks/useGradebookRoster';
import { AuthContext } from '@/context/AuthContextValue';
import { mockAuth } from '@/components/student/studentMocks';

const NOW = new Date(2026, 10, 20, 12).getTime();
const day = (m: number, d: number): number =>
  new Date(2026, m - 1, d, 23, 59).getTime();

const FIRST = [
  'Sofia',
  'Liam',
  'Grace',
  'Owen',
  'Maya',
  'Yusuf',
  'Isabella',
  'Ethan',
  'Amina',
  'Noah',
  'Ava',
  'Elias',
  'Kalia',
  'Priya',
  'Mateo',
  'Zoe',
  'Ibrahim',
  'Lucía',
  'Kai',
  'Nora',
  'Dmitri',
  'Hana',
];
const LAST = [
  'Aguilar',
  'Bennett',
  'Chen',
  'Dahl',
  'Ellison',
  'Farah',
  'Gomez',
  'Hansen',
  'Ibrahim',
  'Johnson',
  'Kowalski',
  'Lindqvist',
  'Moua',
  'Nair',
  'Okonkwo-Fitzgerald',
  'Papadopoulos',
  'Quintero',
  'Rasmussen',
  'Svensson',
  'Thao',
  'Uchenna',
  'Vang',
];

const CLASSES = [
  { id: 'r-p1', name: 'English 8 · Period 1', size: 22, groups: true },
  { id: 'r-p2', name: 'English 8 · Period 2', size: 18, groups: false },
  { id: 'r-p4', name: 'English 8 · Period 4', size: 20, groups: true },
];

const ASSIGN: {
  id: string;
  title: string;
  kind: GradebookKind;
  due: number;
  max: number;
  targets: string[];
}[] = [
  {
    id: 'a1',
    title: 'Reading Check 1',
    kind: 'quiz',
    due: day(9, 12),
    max: 10,
    targets: ['RL.1', 'L.4'],
  },
  {
    id: 'a2',
    title: 'Theme Video Questions',
    kind: 'video-activity',
    due: day(9, 19),
    max: 8,
    targets: ['RL.2'],
  },
  {
    id: 'a3',
    title: 'Character Map',
    kind: 'guided-learning',
    due: day(9, 26),
    max: 6,
    targets: ['RL.3'],
  },
  {
    id: 'a4',
    title: 'Reading Check 2',
    kind: 'quiz',
    due: day(10, 3),
    max: 12,
    targets: ['RL.1', 'RL.2'],
  },
  {
    id: 'a5',
    title: 'Unit 1 Vocabulary Quiz',
    kind: 'quiz',
    due: day(10, 10),
    max: 20,
    targets: ['L.4', 'L.5'],
  },
  {
    id: 'a6',
    title: 'Point of View Mini-Lesson',
    kind: 'video-activity',
    due: day(10, 24),
    max: 5,
    targets: ['RL.6'],
  },
  {
    id: 'a7',
    title: 'Reading Check 3',
    kind: 'quiz',
    due: day(11, 7),
    max: 10,
    targets: ['RL.1', 'RL.3'],
  },
  {
    id: 'a8',
    title: 'The Outsiders Chapters 1-4 Comprehension Quiz',
    kind: 'quiz',
    due: day(11, 14),
    max: 15,
    targets: ['RL.1', 'RL.2', 'RL.6'],
  },
];

// ?weak puts most of the class at Beginning on L.4, so Needs attention lists a Reteach group.
const WEAK = new URLSearchParams(window.location.search).has('weak');

function seeded(i: number, j: number): number {
  const x = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function build() {
  const rosters: ClassRoster[] = [];
  const joins = new Map<string, { studentByUid: Map<string, Student> }>();
  const rows: GradeIndexRow[] = [];
  let n = 0;
  CLASSES.forEach((c, ci) => {
    const students: Student[] = [];
    const byUid = new Map<string, Student>();
    for (let k = 0; k < c.size; k++, n++) {
      const s: Student = {
        id: `s${n}`,
        firstName: FIRST[(n * 7) % FIRST.length],
        lastName: LAST[(n * 5 + ci) % LAST.length],
        pin: String(1000 + n),
      };
      students.push(s);
      byUid.set(`u${n}`, s);
      const skill = 0.45 + seeded(n, 99) * 0.5;
      ASSIGN.forEach((a, j) => {
        const r = seeded(n, j);
        const missing = r < 0.07;
        const growth = j * 0.025;
        const pct = Math.max(
          0.2,
          Math.min(1, skill + growth + (r - 0.5) * 0.3)
        );
        const points = Math.round(pct * a.max * 2) / 2;
        rows.push({
          kind: a.kind,
          sessionId: `${a.id}-${c.id}`,
          studentUid: `u${n}`,
          ownerUid: 'mock-user-id',
          editorUids: [],
          rosterIds: [c.id],
          classIds: [],
          title: a.title,
          rawPct: missing ? null : pct * 100,
          points: missing ? null : points,
          max: a.max,
          state: missing ? 'not-attempted' : 'scored',
          submittedAt: missing ? null : a.due - 3600000,
          dueAt: a.due,
          openAt: a.due - 7 * 86400000,
          closeAt: null,
          createdAt: a.due - 8 * 86400000,
          attempts: [],
          targetEvidence: missing
            ? []
            : a.targets.map((t, k2) => ({
                targetId: `std:${t}`,
                kind: 'standard' as const,
                earned: Math.round(
                  Math.max(
                    0,
                    Math.min(1, pct + (seeded(n + k2, j) - 0.5) * 0.3)
                  ) * (WEAK && t === 'L.4' ? 2.6 : 4)
                ),
                possible: 4,
              })),
          published: true,
          assigned: true,
          updatedAt: NOW,
        });
      });
    }
    rosters.push({
      id: c.id,
      name: c.name,
      driveFileId: null,
      studentCount: students.length,
      createdAt: 0,
      classlinkClassId: `c-${c.id}`,
      students,
      groups: c.groups
        ? [
            {
              id: `${c.id}-g1`,
              name: 'Table 1',
              studentIds: students.slice(0, 5).map((s) => s.id),
            },
            {
              id: `${c.id}-g2`,
              name: 'Reading group B',
              studentIds: students.slice(5, 11).map((s) => s.id),
            },
          ]
        : [],
    });
    joins.set(c.id, { studentByUid: byUid });
  });
  rosters.push({
    id: 'r-pin',
    name: 'Advisory',
    driveFileId: null,
    studentCount: 0,
    createdAt: 0,
    students: [],
  });
  return { rosters, joins, rows };
}

export const AnalysisDevHarness: React.FC = () => {
  const [{ rosters, joins, rows }] = useState(build);
  const source: AnalysisSource = useMemo(
    () => ({
      status: 'ready',
      rows,
      marks: [],
      configs: [],
      scale: DEFAULT_PROFICIENCY_SCALE,
      periods: [
        {
          id: 'q1',
          label: 'Quarter 1',
          start: '2026-08-31',
          end: '2026-10-30',
        },
        {
          id: 'q2',
          label: 'Quarter 2',
          start: '2026-11-02',
          end: '2027-01-22',
        },
      ],
    }),
    [rows]
  );
  const joined: GradebookRostersState = useMemo(
    () => ({
      status: 'ready',
      joins: new Map(
        [...joins].map(([id, j]) => [
          id,
          {
            studentByUid: j.studentByUid,
            studentUidByStudentId: new Map(),
            unmatchedStudentIds: [],
            unrosteredUids: [],
          },
        ])
      ),
    }),
    [joins]
  );
  const [saved, setSaved] = useState<Map<string, CourseProficiency>>(
    () => new Map()
  );
  const proficiency: AnalysisProficiency = useMemo(
    () => ({
      loading: false,
      scaleOptions: [
        {
          value: 'district',
          label: 'District scale',
          scale: DEFAULT_PROFICIENCY_SCALE,
        },
        { value: 'custom', label: 'Custom', scale: null },
      ],
      districtScale: DEFAULT_PROFICIENCY_SCALE,
      valueFor: (id) =>
        courseProficiencyFor(id, saved, () => ({
          body: DEFAULT_GRADEBOOK_SETTINGS,
        })),
      courses: [{ name: 'English 8', rosterIds: ['r-p1', 'r-p4'] }],
      save: (ids, value) => {
        setSaved((m) => {
          const next = new Map(m);
          ids.forEach((id) => next.set(id, { ...value, updatedAt: NOW }));
          return next;
        });
        return Promise.resolve();
      },
    }),
    [saved]
  );
  return (
    <AuthContext.Provider value={mockAuth}>
      <AnalysisPage
        uid="mock-user-id"
        allRosters={rosters}
        source={source}
        joined={joined}
        gradebookOn={false}
        proficiency={proficiency}
        onSaveTeam={() => Promise.resolve()}
        now={NOW}
      />
    </AuthContext.Provider>
  );
};
