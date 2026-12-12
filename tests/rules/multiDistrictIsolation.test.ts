// Two districts on one project: neither district's teachers, admins or students may read or write the other's data.
// Cases the rules still allow are listed in KNOWN_GAPS and run as it.fails, so closing a gap turns the suite red until its entry is removed.
// Updates are tried only where the owner can make the same update (so a refusal is the boundary, not the schema); deletes are tried everywhere.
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
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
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

/** Shares and district-wide copies, authored by the district's teacher. */
function SHARE_FIXTURES(d: District): Record<string, Record<string, unknown>> {
  const teacher = uidOf(d, 'teacher');
  const later = Date.now() + 86_400_000;
  return {
    ...Object.fromEntries(
      [
        'shared_assignments',
        'shared_folders',
        'shared_mini_apps',
        'shared_video_activity_assignments',
        'shared_rubrics',
      ].map((c): [string, Record<string, unknown>] => [
        `${c}/${d}-share`,
        { originalAuthor: teacher, title: `${d} ${c}`, orgId: d },
      ])
    ),
    [`shared_boards/${d}-sub-share`]: {
      originalAuthor: teacher,
      intendedMode: 'substitute',
      expiresAt: later,
      orgId: d,
      title: `${d} sub plans`,
    },
    [`shared_collections/${d}-sub-share`]: {
      originalAuthor: teacher,
      hostUid: teacher,
      intendedMode: 'substitute',
      expiresAt: later,
      orgId: d,
      title: `${d} sub boards`,
    },
    [`synced_video_activities/${d}-group`]: {
      participants: { [teacher]: true },
      title: `${d} synced video`,
    },
    [`plcs/${d}-plc/notes/note-1`]: {
      text: `${d} PLC note`,
      authorUid: teacher,
    },
    [`building_guided_learning_tours/${d}-high`]: {
      orgId: d,
      sets: [{ title: `${d} live tour` }],
    },
  };
}

/** Orono-wide config every signed-in user or any staff account reads today. */
const ORONO_SHARED_CONFIG = [
  'preset_sub_emails/orono-high-school',
  'admin_settings/gradebook',
  'admin_settings/focus_sessions',
  'district_library_index/published',
  'district_library_index/folders',
];

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(RULES_PATH, 'utf8') },
  });
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    const writes: Promise<void>[] = [];
    for (const d of DISTRICTS) {
      for (const [path, data] of Object.entries({
        ...fixtures(d),
        ...SHARE_FIXTURES(d),
      })) {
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
      ...DISTRICTS.map((d) =>
        setDoc(doc(db, `view_as_sessions/view-${d}`), {
          by: SUPER_ADMIN_EMAIL,
          targetUid: uidOf(d, 'teacher'),
          endedAt: null,
        })
      ),
      ...ORONO_SHARED_CONFIG.map((path) =>
        setDoc(doc(db, path), { emails: [emailOf('orono', 'teacher')] })
      ),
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
const CLASS_ID_GAP =
  "AB backlog: an Orono student's list query has no orgId filter, so it still matches another district's session doc by raw class id until class ids carry the district";
const LINK_GAP =
  'decision: a rubric share link opens for anyone signed in, from any district';
const KNOWN_GAPS: Record<string, string> = {
  'a View as tab on the orono teacher cannot read lakeview shared quiz link (answer key)':
    STAFF_GAP,
  'a View as tab on the orono teacher cannot read lakeview synced quiz':
    STAFF_GAP,
  'a View as tab on the orono teacher cannot read lakeview district library item':
    STAFF_GAP,
  'a View as tab on the orono teacher cannot read lakeview building guided learning':
    STAFF_GAP,
  'orono admin cannot delete lakeview quiz response': SITE_ADMIN_GAP,
  'orono admin cannot delete lakeview video_activity_sessions responses':
    SITE_ADMIN_GAP,
  'orono admin cannot delete lakeview guided_learning_sessions responses':
    SITE_ADMIN_GAP,
  'orono admin cannot delete lakeview mini_app_sessions submissions':
    SITE_ADMIN_GAP,
  'orono admin cannot delete lakeview activity_wall_sessions submissions':
    SITE_ADMIN_GAP,
  'orono admin cannot delete lakeview shared quiz link (answer key)':
    SITE_ADMIN_GAP,
  'orono admin cannot delete lakeview district library item': SITE_ADMIN_GAP,
  'orono admin cannot delete lakeview building guided learning': SITE_ADMIN_GAP,
  'orono student cannot list lakeview quiz_sessions by class-101': CLASS_ID_GAP,
  'orono student cannot list lakeview video_activity_sessions by class-101':
    CLASS_ID_GAP,
  'orono student cannot list lakeview guided_learning_sessions by class-101':
    CLASS_ID_GAP,
  'orono student cannot list lakeview mini_app_sessions by class-101':
    CLASS_ID_GAP,
  'orono student cannot list lakeview activity_wall_sessions by class-101':
    CLASS_ID_GAP,
  'orono student cannot list lakeview writing_assignment_sessions by class-101':
    CLASS_ID_GAP,
  'orono student cannot list lakeview flashcard_sessions by class-101':
    CLASS_ID_GAP,
  'lakeview teacher cannot read shared_rubrics/orono-share': LINK_GAP,
  'lakeview admin cannot read shared_rubrics/orono-share': LINK_GAP,
  'lakeview student cannot read shared_rubrics/orono-share': LINK_GAP,
  'orono teacher cannot read shared_assignments/lakeview-share': STAFF_GAP,
  'orono admin cannot read shared_assignments/lakeview-share': SITE_ADMIN_GAP,
  'orono admin cannot delete shared_assignments/lakeview-share': SITE_ADMIN_GAP,
  'orono teacher cannot read shared_folders/lakeview-share': STAFF_GAP,
  'orono admin cannot read shared_folders/lakeview-share': SITE_ADMIN_GAP,
  'orono admin cannot delete shared_folders/lakeview-share': SITE_ADMIN_GAP,
  'orono teacher cannot read shared_mini_apps/lakeview-share': STAFF_GAP,
  'orono admin cannot read shared_mini_apps/lakeview-share': SITE_ADMIN_GAP,
  'orono admin cannot delete shared_mini_apps/lakeview-share': SITE_ADMIN_GAP,
  'orono teacher cannot read shared_video_activity_assignments/lakeview-share':
    STAFF_GAP,
  'orono admin cannot read shared_video_activity_assignments/lakeview-share':
    SITE_ADMIN_GAP,
  'orono admin cannot delete shared_video_activity_assignments/lakeview-share':
    SITE_ADMIN_GAP,
  'orono teacher cannot read shared_rubrics/lakeview-share': LINK_GAP,
  'orono admin cannot read shared_rubrics/lakeview-share': LINK_GAP,
  'orono admin cannot delete shared_rubrics/lakeview-share': SITE_ADMIN_GAP,
  'orono student cannot read shared_rubrics/lakeview-share': LINK_GAP,
  'orono teacher cannot read shared_boards/lakeview-sub-share': STAFF_GAP,
  'orono admin cannot read shared_boards/lakeview-sub-share': SITE_ADMIN_GAP,
  'orono admin cannot delete shared_boards/lakeview-sub-share': SITE_ADMIN_GAP,
  'orono teacher cannot read shared_collections/lakeview-sub-share': STAFF_GAP,
  'orono admin cannot read shared_collections/lakeview-sub-share':
    SITE_ADMIN_GAP,
  'orono admin cannot delete shared_collections/lakeview-sub-share':
    SITE_ADMIN_GAP,
  'orono teacher cannot read synced_video_activities/lakeview-group': STAFF_GAP,
  'orono admin cannot read synced_video_activities/lakeview-group':
    SITE_ADMIN_GAP,
  'orono teacher cannot read building_guided_learning_tours/lakeview-high':
    STAFF_GAP,
  'orono admin cannot read building_guided_learning_tours/lakeview-high':
    SITE_ADMIN_GAP,
  'orono admin cannot delete building_guided_learning_tours/lakeview-high':
    SITE_ADMIN_GAP,
  'lakeview teacher reads its own building_guided_learning_tours/lakeview-high':
    OWN_DISTRICT_GAP,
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
  /** The owner can make the same update, so a refused one from another district is the boundary, not the schema. */
  ownerWrites?: boolean;
  /** An update the doc's schema accepts; defaults to one free-form field. */
  patch?: Record<string, unknown>;
}

const patchOf = (item: OwnedDoc, by: string) =>
  item.patch ?? { hijackedBy: by };

/** Session kinds whose teacher may edit a student's response doc freely. */
const OWNER_EDITS_RESPONSE = new Set([
  'video_activity_sessions',
  'guided_learning_sessions',
]);

/** Deletes a doc as `db`, then puts the fixture back whatever happened, so a gap that lets the delete through can't starve later cases. */
async function tryDelete(
  db: Firestore,
  path: string,
  data: Record<string, unknown>
) {
  try {
    await assertFails(deleteDoc(doc(db, path)));
  } finally {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore() as unknown as Firestore, path), data)
    );
  }
}

/** A quiz join as the student app writes it. */
const joinPayload = (u: string) => ({
  studentUid: u,
  joinedAt: Date.now(),
  status: 'joined',
  answers: [],
  score: null,
});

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
    ownerWrites: true,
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
    ownerWrites: true,
    label: 'quiz response',
    path: (d) =>
      `quiz_sessions/${d}-quiz-session/responses/${uidOf(d, 'student')}`,
    owner: 'teacher',
  },
  ...ASSIGNMENT_KINDS.map(([coll, sub]) => ({
    ownerWrites: OWNER_EDITS_RESPONSE.has(coll),
    label: `${coll} ${sub}`,
    path: (d: District) =>
      `${coll}/${uidOf(d, 'teacher')}_session/${sub}/${uidOf(d, 'student')}`,
    owner: 'teacher' as const,
  })),
  {
    ownerWrites: true,
    patch: { updatedAt: 1 },
    label: 'gradebook mark',
    path: (d) => `gradebook_marks/${d}-quiz-session__${uidOf(d, 'student')}`,
    owner: 'teacher',
  },
  {
    ownerWrites: true,
    patch: { updatedAt: 1 },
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
    ownerWrites: true,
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
          updateDoc(
            doc(as(d, item.owner as Role), item.path(d)),
            patchOf(item, uidOf(d, item.owner as Role))
          )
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
          const updateName = `${attacker} ${role} cannot update ${victim} ${item.label}`;
          if (item.ownerWrites || KNOWN_GAPS[updateName]) {
            denies(updateName, async () => {
              await assertFails(
                updateDoc(
                  doc(as(attacker, role), item.path(victim)),
                  patchOf(item, uidOf(attacker, role))
                )
              );
            });
          }
          denies(
            `${attacker} ${role} cannot delete ${victim} ${item.label}`,
            async () => {
              const path = item.path(victim);
              await tryDelete(as(attacker, role), path, fixtures(victim)[path]);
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
                joinPayload(uidOf(victim, 'student'))
              )
            );
          }
        );
      }
    });
  }
});

/** A second ClassLink student in district `d`, enrolled in the shared raw class id. */
const asNewStudent = (d: District): Firestore =>
  testEnv
    .authenticatedContext(`${d}-new-student-uid`, tokenFor(d, 'student'))
    .firestore() as unknown as Firestore;

describe('a student holding the same raw ClassLink class id as the other district', () => {
  for (const d of DISTRICTS) {
    it(`${d} student joins its own district's session for ${SHARED_CLASS_ID}`, async () => {
      await assertSucceeds(
        setDoc(
          doc(
            asNewStudent(d),
            `quiz_sessions/${d}-quiz-session/responses/${d}-new-student-uid`
          ),
          joinPayload(`${d}-new-student-uid`)
        )
      );
    });
  }
  for (const victim of DISTRICTS) {
    const attacker = other(victim);
    denies(
      `${attacker} student cannot join the ${victim} session for ${SHARED_CLASS_ID}`,
      async () => {
        await assertFails(
          setDoc(
            doc(
              asNewStudent(attacker),
              `quiz_sessions/${victim}-quiz-session/responses/${attacker}-new-student-uid`
            ),
            joinPayload(`${attacker}-new-student-uid`)
          )
        );
      }
    );
    for (const coll of ['quiz_sessions', ...ASSIGNMENT_KINDS.map(([c]) => c)]) {
      denies(
        `${attacker} student cannot list ${victim} ${coll} by ${SHARED_CLASS_ID}`,
        async () => {
          await assertFails(
            getDocs(
              query(
                collection(as(attacker, 'student'), coll),
                where('classIds', 'array-contains-any', [SHARED_CLASS_ID])
              )
            )
          );
        }
      );
    }
  }
});

describe('sessions carry their district', () => {
  const ALL_SESSIONS = ['quiz_sessions', ...ASSIGNMENT_KINDS.map(([c]) => c)];

  it('an Orono student lists and joins a session with no orgId, as today', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(
        doc(
          ctx.firestore() as unknown as Firestore,
          'quiz_sessions/legacy-orono'
        ),
        {
          teacherUid: uidOf('orono', 'teacher'),
          classIds: [SHARED_CLASS_ID],
          status: 'active',
        }
      )
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(as('orono', 'student'), 'quiz_sessions'),
          where('classIds', 'array-contains-any', [SHARED_CLASS_ID])
        )
      )
    );
    await assertSucceeds(
      setDoc(
        doc(
          asNewStudent('orono'),
          'quiz_sessions/legacy-orono/responses/orono-new-student-uid'
        ),
        joinPayload('orono-new-student-uid')
      )
    );
    await assertFails(
      setDoc(
        doc(
          asNewStudent('lakeview'),
          'quiz_sessions/legacy-orono/responses/lakeview-new-student-uid'
        ),
        joinPayload('lakeview-new-student-uid')
      )
    );
  });

  for (const coll of ALL_SESSIONS) {
    it(`a lakeview student lists its own ${coll} when it filters on its orgId`, async () => {
      await assertSucceeds(
        getDocs(
          query(
            collection(as('lakeview', 'student'), coll),
            where('orgId', '==', 'lakeview'),
            where('classIds', 'array-contains-any', [SHARED_CLASS_ID])
          )
        )
      );
    });
  }

  it("a lakeview student's own-district filter never reaches Orono's sessions", async () => {
    await assertFails(
      getDocs(
        query(
          collection(as('lakeview', 'student'), 'quiz_sessions'),
          where('orgId', '==', 'orono'),
          where('classIds', 'array-contains-any', [SHARED_CLASS_ID])
        )
      )
    );
  });

  const wall = (d: District, id: string, extra: Record<string, unknown>) =>
    setDoc(
      doc(
        as(d, 'teacher'),
        `activity_wall_sessions/${uidOf(d, 'teacher')}_${id}`
      ),
      {
        teacherUid: uidOf(d, 'teacher'),
        classIds: [SHARED_CLASS_ID],
        ...extra,
      }
    );

  it('an Orono teacher creates a session with no orgId, as today', async () => {
    await assertSucceeds(wall('orono', 'new-1', {}));
  });

  it('an Orono teacher cannot stamp another district on a session', async () => {
    await assertFails(wall('orono', 'new-2', { orgId: 'lakeview' }));
  });

  it("a lakeview teacher's session cannot leave out or misname its district", async () => {
    await assertFails(wall('lakeview', 'new-3', {}));
    await assertFails(wall('lakeview', 'new-4', { orgId: 'orono' }));
  });

  // Session writes need staffMemberOk, which only reads Orono's members until slice B.
  it.fails(
    `a lakeview teacher creates a session stamped lakeview [known gap: ${OWN_DISTRICT_GAP}]`,
    async () => {
      await assertSucceeds(wall('lakeview', 'new-5', { orgId: 'lakeview' }));
    }
  );

  it("a session's district never changes", async () => {
    const ref = `activity_wall_sessions/${uidOf('orono', 'teacher')}_session`;
    await assertFails(
      updateDoc(doc(as('orono', 'teacher'), ref), { orgId: 'lakeview' })
    );
    await assertSucceeds(
      updateDoc(doc(as('orono', 'teacher'), ref), { status: 'active' })
    );
  });
});

describe('shares, sub plans and district-wide copies stay inside their district', () => {
  const SHARES = [
    'shared_assignments',
    'shared_folders',
    'shared_mini_apps',
    'shared_video_activity_assignments',
    'shared_rubrics',
  ];
  const paths = (d: District) => [
    ...SHARES.map((c) => `${c}/${d}-share`),
    `shared_boards/${d}-sub-share`,
    `shared_collections/${d}-sub-share`,
    `synced_video_activities/${d}-group`,
    `plcs/${d}-plc/notes/note-1`,
    `building_guided_learning_tours/${d}-high`,
  ];
  for (const victim of DISTRICTS) {
    const attacker = other(victim);
    for (const path of paths(victim)) {
      for (const role of ROLES) {
        denies(`${attacker} ${role} cannot read ${path}`, async () => {
          await assertFails(getDoc(doc(as(attacker, role), path)));
        });
        denies(`${attacker} ${role} cannot delete ${path}`, async () => {
          await tryDelete(
            as(attacker, role),
            path,
            SHARE_FIXTURES(victim)[path]
          );
        });
      }
    }
  }
  for (const d of DISTRICTS) {
    for (const path of paths(d)) {
      denies(`${d} teacher reads its own ${path}`, async () => {
        await assertSucceeds(getDoc(doc(as(d, 'teacher'), path)));
      });
    }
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
  for (const path of ORONO_SHARED_CONFIG) {
    for (const role of ROLES) {
      denies(`lakeview ${role} cannot read ${path}`, async () => {
        await assertFails(getDoc(doc(as('lakeview', role), path)));
      });
    }
  }
  it('Orono super admin still reads admin settings (super admins unchanged)', async () => {
    await assertSucceeds(
      getDoc(doc(asSuperAdmin(), 'admin_settings/user_roles'))
    );
  });
});

/** A super admin's View as tab on district `d`'s teacher (read-only unless `ro` is false). */
const asViewAs = (d: District, ro = true): Firestore =>
  testEnv
    .authenticatedContext(uidOf(d, 'teacher'), {
      ...tokenFor(d, 'teacher'),
      firebase: { sign_in_provider: 'custom' },
      viewAs: {
        by: SUPER_ADMIN_EMAIL,
        sid: `view-${d}`,
        ro,
        adminTarget: false,
        exp: Date.now() + 30 * 60 * 1000,
      },
    })
    .firestore() as unknown as Firestore;

describe('View as stays inside the viewed teacher’s district', () => {
  for (const d of DISTRICTS) {
    const o = other(d);
    it(`a View as tab on the ${d} teacher reads that teacher’s board`, async () => {
      await assertSucceeds(
        getDoc(
          doc(asViewAs(d), `users/${uidOf(d, 'teacher')}/dashboards/board-1`)
        )
      );
    });
    it(`an unlocked View as tab on the ${d} teacher edits that teacher’s board`, async () => {
      await assertSucceeds(
        updateDoc(
          doc(
            asViewAs(d, false),
            `users/${uidOf(d, 'teacher')}/dashboards/board-1`
          ),
          { viewedBy: 'super' }
        )
      );
    });
    for (const item of OWNED_DOCS) {
      denies(
        `a View as tab on the ${d} teacher cannot read ${o} ${item.label}`,
        async () => {
          await assertFails(getDoc(doc(asViewAs(d), item.path(o))));
        }
      );
    }
    denies(
      `a read-only View as tab on the ${d} teacher cannot edit the board`,
      async () => {
        await assertFails(
          updateDoc(
            doc(asViewAs(d), `users/${uidOf(d, 'teacher')}/dashboards/board-1`),
            { viewedBy: 'super' }
          )
        );
      }
    );
    denies(
      `an unlocked View as tab on the ${d} teacher cannot edit a ${o} board`,
      async () => {
        await assertFails(
          updateDoc(
            doc(
              asViewAs(d, false),
              `users/${uidOf(o, 'teacher')}/dashboards/board-1`
            ),
            { viewedBy: 'super' }
          )
        );
      }
    );
  }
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
