// Two districts on one project: neither district's teachers, admins or students may read or write the other's data.
// Cases the rules still allow are listed in KNOWN_GAPS and run as it.fails, so closing a gap turns the suite red until its entry is removed.
//
// Requires a running Firestore emulator. Invoke via:
//   pnpm run test:rules

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-multi-district-isolation';
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

type District = 'orono' | 'lakeview';
const DISTRICTS: readonly District[] = ['orono', 'lakeview'];
const DOMAIN: Record<District, string> = {
  orono: 'orono.k12.mn.us',
  lakeview: 'lakeview.k12.mn.us',
};
const other = (d: District): District => (d === 'orono' ? 'lakeview' : 'orono');

// ClassLink sourcedIds are unique per tenant only, so both districts can hand out the same raw class id.
const SHARED_CLASS_ID = 'class-101';

// Every other assignment kind's student work: session collection and its per-student subcollection.
// Session ids start with the teacher's uid, as Activity Wall ids do.
const ASSIGNMENT_KINDS: readonly [string, string][] = [
  ['video_activity_sessions', 'responses'],
  ['guided_learning_sessions', 'responses'],
  ['mini_app_sessions', 'submissions'],
  ['activity_wall_sessions', 'submissions'],
  ['writing_assignment_sessions', 'responses'],
  ['flashcard_sessions', 'progress'],
];

type Role = 'teacher' | 'admin' | 'student';
const ROLES: readonly Role[] = ['teacher', 'admin', 'student'];

const uidOf = (d: District, r: Role) => `${d}-${r}-uid`;
const emailOf = (d: District, r: 'teacher' | 'admin') => `${r}@${DOMAIN[d]}`;
const SUPER_ADMIN_EMAIL = 'super.admin@orono.k12.mn.us';

let testEnv: RulesTestEnvironment;

// Every claim the rules read is spelled out, as the production tokens carry them.
function tokenFor(d: District, r: Role): Record<string, unknown> {
  if (r === 'student') {
    return {
      email: '',
      email_verified: false,
      studentRole: true,
      classIds: [SHARED_CLASS_ID],
      orgId: d,
      firebase: { sign_in_provider: 'custom' },
    };
  }
  return {
    email: emailOf(d, r),
    email_verified: true,
    studentRole: false,
    orgId: d,
    firebase: { sign_in_provider: 'google.com' },
  };
}

const as = (d: District, r: Role): Firestore =>
  testEnv
    .authenticatedContext(uidOf(d, r), tokenFor(d, r))
    .firestore() as unknown as Firestore;

const asSuperAdmin = (): Firestore =>
  testEnv
    .authenticatedContext('super-admin-uid', {
      email: SUPER_ADMIN_EMAIL,
      email_verified: true,
      studentRole: false,
      orgId: 'orono',
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore() as unknown as Firestore;

/** One district's data, in the shapes the app writes it; `d` stamps orgId where a doc carries one. */
function fixtures(d: District): Record<string, Record<string, unknown>> {
  const teacher = uidOf(d, 'teacher');
  const student = uidOf(d, 'student');
  const session = `${d}-quiz-session`;
  const now = Date.now();
  return {
    [`organizations/${d}`]: { name: d, plan: d === 'orono' ? null : 'full' },
    [`organizations/${d}/members/${emailOf(d, 'teacher')}`]: {
      email: emailOf(d, 'teacher'),
      orgId: d,
      roleId: 'teacher',
      status: 'active',
    },
    [`organizations/${d}/members/${emailOf(d, 'admin')}`]: {
      email: emailOf(d, 'admin'),
      orgId: d,
      roleId: 'domain_admin',
      status: 'active',
    },
    [`organizations/${d}/domains/${DOMAIN[d]}`]: {
      domain: `@${DOMAIN[d]}`,
      status: 'verified',
    },
    [`organizations/${d}/buildings/${d}-high`]: { name: `${d} High` },
    [`organizations/${d}/analytics/snapshot`]: {
      members: [emailOf(d, 'teacher')],
    },
    [`users/${teacher}`]: { email: emailOf(d, 'teacher') },
    [`users/${teacher}/userProfile/profile`]: {
      selectedBuildings: [`${d}-high`],
      gradesTaught: [],
    },
    [`users/${teacher}/dashboards/board-1`]: { name: `${d} board` },
    [`users/${teacher}/quizzes/quiz-1`]: { title: `${d} quiz` },
    [`users/${teacher}/rosters/roster-1`]: {
      name: `${d} period 1`,
      classlinkClassId: SHARED_CLASS_ID,
    },
    [`users/${teacher}/rubrics/rubric-1`]: { title: `${d} rubric` },
    [`quiz_sessions/${session}`]: {
      teacherUid: teacher,
      classIds: [SHARED_CLASS_ID],
      orgId: d,
      status: 'active',
    },
    [`quiz_sessions/${session}/responses/${student}`]: {
      studentUid: student,
      status: 'submitted',
      answers: [],
    },
    ...Object.fromEntries(
      ASSIGNMENT_KINDS.flatMap(
        ([coll, sub]): [string, Record<string, unknown>][] => [
          [
            `${coll}/${teacher}_session`,
            {
              teacherUid: teacher,
              classIds: [SHARED_CLASS_ID],
              orgId: d,
              status: 'active',
            },
          ],
          [
            `${coll}/${teacher}_session/${sub}/${student}`,
            { studentUid: student, uid: student, status: 'submitted' },
          ],
        ]
      )
    ),
    [`gradebook_marks/${session}__${student}`]: {
      kind: 'quiz',
      sessionId: session,
      studentUid: student,
      ownerUid: teacher,
      editorUids: [],
      rosterIds: ['roster-1'],
      flags: [],
      suppressedAuto: [],
      updatedAt: now,
    },
    [`gradebook_columns/${session}`]: {
      kind: 'quiz',
      sessionId: session,
      ownerUid: teacher,
      editorUids: [],
      countsTowardOverall: true,
      attemptPolicy: 'latest',
      targets: [],
      hiddenInRosterIds: [],
      updatedAt: now,
    },
    [`gradebook_district_configs/${d}-config`]: {
      orgId: d,
      buildingIds: [`${d}-high`],
      name: `${d} standard`,
    },
    [`student_grades/${student}/classes/${SHARED_CLASS_ID}`]: {
      overall: 91,
    },
    [`student_assignments/${student}/items/${session}`]: {
      sessionId: session,
      classId: SHARED_CLASS_ID,
    },
    [`plcs/${d}-plc`]: {
      orgId: d,
      name: `${d} PLC`,
      memberUids: [teacher],
      members: { [teacher]: { email: emailOf(d, 'teacher') } },
    },
    [`plcIndex/${d}-plc`]: {
      orgId: d,
      name: `${d} PLC`,
      memberUids: [teacher],
    },
    [`announcements/${d}-announcement`]: {
      orgId: d,
      title: `${d} announcement`,
    },
    [`ai_usage/${teacher}_2026-12-11`]: { count: 3 },
    [`district_usage/${d}/days/2026-12-11__ai`]: { calls: 3 },
    [`shared_quizzes/${d}-share`]: {
      originalAuthor: teacher,
      title: `${d} shared quiz`,
      questions: [{ id: 'q1', correctAnswer: 'B' }],
    },
    [`shared_quizzes/${d}-colleague-share`]: {
      originalAuthor: `${d}-colleague-uid`,
      title: `${d} colleague quiz`,
    },
    [`synced_quizzes/${d}-colleague-group`]: {
      participants: { [`${d}-colleague-uid`]: true },
      title: `${d} colleague synced quiz`,
    },
    [`synced_quizzes/${d}-group`]: {
      participants: { [teacher]: true },
      title: `${d} synced quiz`,
    },
    [`district_library/${d}-item`]: {
      id: `${d}-item`,
      orgId: d,
      kind: 'quiz',
      status: 'published',
      title: `${d} district quiz`,
      syncGroupId: `${d}-group`,
      contentVersion: 1,
      questionCount: 1,
      everyone: true,
      targetBuildings: [],
      targetGrades: [],
      targetEmails: [],
      gradeBuildings: [],
      createdAt: now,
      updatedAt: now,
    },
    [`building_guided_learning/${d}-high`]: {
      orgId: d,
      sets: [{ title: `${d} tour` }],
    },
  };
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(RULES_PATH, 'utf8') },
  });
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    const writes: Promise<void>[] = [];
    for (const d of DISTRICTS) {
      for (const [path, data] of Object.entries(fixtures(d))) {
        writes.push(setDoc(doc(db, path), data));
      }
    }
    // Orono's domain admin as organizationMembersSync mirrors it; another district's admin never gets an /admins doc.
    writes.push(
      setDoc(doc(db, `admins/${emailOf('orono', 'admin')}`), {
        source: 'organizationMembersSync',
        orgId: 'orono',
        roleId: 'domain_admin',
      }),
      setDoc(doc(db, `admins/${SUPER_ADMIN_EMAIL}`), {
        email: SUPER_ADMIN_EMAIL,
      }),
      setDoc(doc(db, `organizations/orono/members/${SUPER_ADMIN_EMAIL}`), {
        email: SUPER_ADMIN_EMAIL,
        orgId: 'orono',
        roleId: 'super_admin',
        status: 'active',
      }),
      setDoc(doc(db, 'admin_settings/user_roles'), { roles: {} }),
      setDoc(doc(db, 'admin_settings/sign_in_allowlist'), { enabled: false }),
      setDoc(doc(db, 'global_permissions/gradebook'), {
        enabled: true,
        betaUsers: [emailOf('orono', 'teacher')],
      }),
      setDoc(doc(db, 'feature_permissions/quiz'), {
        enabled: true,
        betaUsers: [emailOf('orono', 'teacher')],
      })
    );
    await Promise.all(writes);
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

/**
 * Cases the rules still allow, keyed by test name, with who closes each.
 * Each runs as it.fails: when the gap closes, the case starts failing until its line is deleted here.
 */
const SITE_ADMIN_GAP =
  'slice B: an Orono domain_admin mirrored into /admins passes isAdmin()/isSiteAdmin() on every district';
const STAFF_GAP =
  'slice B: isDistrictStaff() admits any Orono staff, so district-wide docs need the caller and the doc in one district';
const OWN_DISTRICT_GAP =
  'slice B: isDistrictStaff() only knows @orono, so another district cannot reach its own district-wide docs';
const KNOWN_GAPS: Record<string, string> = {
  'orono admin cannot read lakeview quiz response': SITE_ADMIN_GAP,
  'orono admin cannot update lakeview quiz response': SITE_ADMIN_GAP,
  'orono admin cannot read lakeview shared quiz link (answer key)':
    SITE_ADMIN_GAP,
  'orono admin cannot update lakeview shared quiz link (answer key)':
    SITE_ADMIN_GAP,
  'orono admin cannot read lakeview synced quiz': SITE_ADMIN_GAP,
  'orono admin cannot read lakeview district library item': SITE_ADMIN_GAP,
  'orono admin cannot read lakeview building guided learning': SITE_ADMIN_GAP,
  'orono admin cannot update lakeview building guided learning': SITE_ADMIN_GAP,
  'orono admin cannot read lakeview AI usage counter': SITE_ADMIN_GAP,
  'orono admin cannot read lakeview video_activity_sessions responses':
    SITE_ADMIN_GAP,
  'orono admin cannot update lakeview video_activity_sessions responses':
    SITE_ADMIN_GAP,
  'orono admin cannot read lakeview guided_learning_sessions responses':
    SITE_ADMIN_GAP,
  'orono admin cannot update lakeview guided_learning_sessions responses':
    SITE_ADMIN_GAP,
  'orono admin cannot read lakeview mini_app_sessions submissions':
    SITE_ADMIN_GAP,
  'orono admin cannot read lakeview activity_wall_sessions submissions':
    SITE_ADMIN_GAP,
  'orono teacher cannot read lakeview shared quiz link (answer key)': STAFF_GAP,
  'orono teacher cannot read lakeview synced quiz': STAFF_GAP,
  'orono teacher cannot read lakeview district library item': STAFF_GAP,
  'orono teacher cannot read lakeview building guided learning': STAFF_GAP,
  'lakeview teacher reads its own building guided learning': OWN_DISTRICT_GAP,
  'lakeview teacher reads a colleague’s shared quiz link': OWN_DISTRICT_GAP,
  'lakeview teacher reads a colleague’s synced quiz': OWN_DISTRICT_GAP,
  'lakeview teacher reads its district library item': OWN_DISTRICT_GAP,
};

/** A denial case; a KNOWN_GAPS entry flips it to it.fails. */
function denies(name: string, fn: () => Promise<unknown>): void {
  const gap = KNOWN_GAPS[name];
  if (gap) it.fails(`${name} [known gap: ${gap}]`, fn);
  else it(name, fn);
}

/** Data one district owns, the role that legitimately reads it, and whether a client may write it at all. */
interface OwnedDoc {
  label: string;
  path: (d: District) => string;
  owner: Role | 'none';
  /** The owner may update any field, so a refused update by another district is the boundary, not the schema. */
  ownerWrites?: boolean;
}

const OWNED_DOCS: OwnedDoc[] = [
  // Boards and the teacher's own library.
  {
    ownerWrites: true,
    label: 'user root doc',
    path: (d) => `users/${uidOf(d, 'teacher')}`,
    owner: 'teacher',
  },
  {
    ownerWrites: true,
    label: 'board',
    path: (d) => `users/${uidOf(d, 'teacher')}/dashboards/board-1`,
    owner: 'teacher',
  },
  {
    ownerWrites: true,
    label: 'library quiz',
    path: (d) => `users/${uidOf(d, 'teacher')}/quizzes/quiz-1`,
    owner: 'teacher',
  },
  {
    label: 'roster',
    path: (d) => `users/${uidOf(d, 'teacher')}/rosters/roster-1`,
    owner: 'teacher',
  },
  {
    label: 'rubric',
    path: (d) => `users/${uidOf(d, 'teacher')}/rubrics/rubric-1`,
    owner: 'teacher',
  },
  {
    ownerWrites: true,
    label: 'user profile',
    path: (d) => `users/${uidOf(d, 'teacher')}/userProfile/profile`,
    owner: 'teacher',
  },
  // Student work and grades.
  {
    label: 'quiz response',
    path: (d) =>
      `quiz_sessions/${d}-quiz-session/responses/${uidOf(d, 'student')}`,
    owner: 'teacher',
  },
  ...ASSIGNMENT_KINDS.map(([coll, sub]) => ({
    label: `${coll} ${sub}`,
    path: (d: District) =>
      `${coll}/${uidOf(d, 'teacher')}_session/${sub}/${uidOf(d, 'student')}`,
    owner: 'teacher' as const,
  })),
  {
    label: 'gradebook mark',
    path: (d) => `gradebook_marks/${d}-quiz-session__${uidOf(d, 'student')}`,
    owner: 'teacher',
  },
  {
    label: 'gradebook column',
    path: (d) => `gradebook_columns/${d}-quiz-session`,
    owner: 'teacher',
  },
  {
    label: 'student grade',
    path: (d) =>
      `student_grades/${uidOf(d, 'student')}/classes/${SHARED_CLASS_ID}`,
    owner: 'student',
  },
  {
    label: 'student assignment pointer',
    path: (d) =>
      `student_assignments/${uidOf(d, 'student')}/items/${d}-quiz-session`,
    owner: 'student',
  },
  {
    label: 'gradebook district config',
    path: (d) => `gradebook_district_configs/${d}-config`,
    owner: 'teacher',
  },
  // PLCs and sharing.
  { label: 'PLC', path: (d) => `plcs/${d}-plc`, owner: 'teacher' },
  {
    label: 'PLC directory entry',
    path: (d) => `plcIndex/${d}-plc`,
    owner: 'teacher',
  },
  {
    label: 'shared quiz link (answer key)',
    path: (d) => `shared_quizzes/${d}-share`,
    owner: 'teacher',
  },
  {
    label: 'synced quiz',
    path: (d) => `synced_quizzes/${d}-group`,
    owner: 'teacher',
  },
  {
    label: 'district library item',
    path: (d) => `district_library/${d}-item`,
    owner: 'none',
  },
  {
    label: 'building guided learning',
    path: (d) => `building_guided_learning/${d}-high`,
    owner: 'teacher',
  },
  {
    label: 'announcement',
    path: (d) => `announcements/${d}-announcement`,
    owner: 'teacher',
  },
  // Org settings and the users list.
  { label: 'org doc', path: (d) => `organizations/${d}`, owner: 'teacher' },
  {
    label: 'users list (member doc)',
    path: (d) => `organizations/${d}/members/${emailOf(d, 'teacher')}`,
    owner: 'teacher',
  },
  {
    label: 'buildings',
    path: (d) => `organizations/${d}/buildings/${d}-high`,
    owner: 'teacher',
  },
  {
    label: 'domains',
    path: (d) => `organizations/${d}/domains/${DOMAIN[d]}`,
    owner: 'teacher',
  },
  {
    label: 'org analytics',
    path: (d) => `organizations/${d}/analytics/snapshot`,
    owner: 'admin',
  },
  // Usage.
  {
    label: 'AI usage counter',
    path: (d) => `ai_usage/${uidOf(d, 'teacher')}_2026-12-11`,
    owner: 'teacher',
  },
  {
    label: 'district usage ledger',
    path: (d) => `district_usage/${d}/days/2026-12-11__ai`,
    owner: 'none',
  },
];

describe('fixtures are readable by their own district', () => {
  for (const d of DISTRICTS) {
    for (const item of OWNED_DOCS) {
      if (item.owner === 'none') continue;
      const name = `${d} ${item.owner} reads its own ${item.label}`;
      denies(name, async () => {
        await assertSucceeds(
          getDoc(doc(as(d, item.owner as Role), item.path(d)))
        );
      });
    }
  }
});

describe('owners can write the fields the cross-district cases try', () => {
  for (const d of DISTRICTS) {
    for (const item of OWNED_DOCS) {
      if (!item.ownerWrites) continue;
      it(`${d} ${item.owner} updates its own ${item.label}`, async () => {
        await assertSucceeds(
          updateDoc(doc(as(d, item.owner as Role), item.path(d)), {
            hijackedBy: uidOf(d, item.owner as Role),
          })
        );
      });
    }
  }
});

describe('each district reaches its own district-wide data', () => {
  for (const d of DISTRICTS) {
    denies(`${d} teacher reads a colleague’s shared quiz link`, async () => {
      await assertSucceeds(
        getDoc(doc(as(d, 'teacher'), `shared_quizzes/${d}-colleague-share`))
      );
    });
    denies(`${d} teacher reads a colleague’s synced quiz`, async () => {
      await assertSucceeds(
        getDoc(doc(as(d, 'teacher'), `synced_quizzes/${d}-colleague-group`))
      );
    });
    denies(`${d} teacher reads its district library item`, async () => {
      await assertSucceeds(
        getDoc(doc(as(d, 'teacher'), `district_library/${d}-item`))
      );
    });
  }
});

describe('no district reads or writes another district’s data', () => {
  for (const victim of DISTRICTS) {
    const attacker = other(victim);
    describe(`${attacker} → ${victim}`, () => {
      for (const item of OWNED_DOCS) {
        for (const role of ROLES) {
          denies(
            `${attacker} ${role} cannot read ${victim} ${item.label}`,
            async () => {
              await assertFails(
                getDoc(doc(as(attacker, role), item.path(victim)))
              );
            }
          );
          denies(
            `${attacker} ${role} cannot update ${victim} ${item.label}`,
            async () => {
              await assertFails(
                updateDoc(doc(as(attacker, role), item.path(victim)), {
                  hijackedBy: uidOf(attacker, role),
                })
              );
            }
          );
        }
      }
      for (const role of ROLES) {
        denies(
          `${attacker} ${role} cannot create a board in a ${victim} teacher's account`,
          async () => {
            await assertFails(
              setDoc(
                doc(
                  as(attacker, role),
                  `users/${uidOf(victim, 'teacher')}/dashboards/planted`
                ),
                { name: 'planted' }
              )
            );
          }
        );
        denies(
          `${attacker} ${role} cannot create a response as a ${victim} student`,
          async () => {
            await assertFails(
              setDoc(
                doc(
                  as(attacker, role),
                  `quiz_sessions/${victim}-quiz-session/responses/${uidOf(victim, 'student')}-2`
                ),
                {
                  studentUid: uidOf(victim, 'student'),
                  status: 'joined',
                  answers: [],
                }
              )
            );
          }
        );
      }
    });
  }
});

describe('a student holding the same raw ClassLink class id as the other district', () => {
  for (const victim of DISTRICTS) {
    const attacker = other(victim);
    denies(
      `${attacker} student cannot join the ${victim} session for ${SHARED_CLASS_ID}`,
      async () => {
        await assertFails(
          setDoc(
            doc(
              as(attacker, 'student'),
              `quiz_sessions/${victim}-quiz-session/responses/${uidOf(attacker, 'student')}`
            ),
            {
              studentUid: uidOf(attacker, 'student'),
              status: 'joined',
              answers: [],
            }
          )
        );
      }
    );
  }
});

describe('Orono-owned global settings stay out of other districts’ reach', () => {
  const ADMIN_ONLY = [
    'admin_settings/user_roles',
    'admin_settings/sign_in_allowlist',
    'global_permissions/gradebook',
    'feature_permissions/quiz',
  ];
  for (const path of ADMIN_ONLY) {
    for (const role of ROLES) {
      denies(`lakeview ${role} cannot read ${path}`, async () => {
        await assertFails(getDoc(doc(as('lakeview', role), path)));
      });
      denies(`lakeview ${role} cannot write ${path}`, async () => {
        await assertFails(
          setDoc(
            doc(as('lakeview', role), path),
            { hijacked: true },
            { merge: true }
          )
        );
      });
    }
  }
  it('Orono super admin still reads admin settings (super admins unchanged)', async () => {
    await assertSucceeds(
      getDoc(doc(asSuperAdmin(), 'admin_settings/user_roles'))
    );
  });
});

describe('super admins keep their reach across districts', () => {
  it('reads another district’s org doc and member list', async () => {
    await assertSucceeds(getDoc(doc(asSuperAdmin(), 'organizations/lakeview')));
    await assertSucceeds(
      getDoc(
        doc(
          asSuperAdmin(),
          `organizations/lakeview/members/${emailOf('lakeview', 'teacher')}`
        )
      )
    );
  });
  it('reads another district’s quiz responses', async () => {
    await assertSucceeds(
      getDoc(
        doc(
          asSuperAdmin(),
          `quiz_sessions/lakeview-quiz-session/responses/${uidOf('lakeview', 'student')}`
        )
      )
    );
  });
});
