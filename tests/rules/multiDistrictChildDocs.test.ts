import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

type District = 'orono' | 'lakeview';
const DISTRICTS: readonly District[] = ['orono', 'lakeview'];
const DOMAIN: Record<District, string> = {
  orono: 'orono.k12.mn.us',
  lakeview: 'lakeview.k12.mn.us',
};
const ORONO_ADMIN = `admin@${DOMAIN.orono}`;
const SUPER_ADMIN = 'super.admin@orono.k12.mn.us';

let testEnv: RulesTestEnvironment;

const teacherOf = (d: District) => `cd-${d}-teacher`;
const studentOf = (d: District) => `cd-${d}-student`;
const stampOf = (d: District) => (d === 'orono' ? {} : { orgId: d });

const staff = (uid: string, email: string, orgId: string): Firestore =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      studentRole: false,
      orgId,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore() as unknown as Firestore;
const asTeacher = (d: District) =>
  staff(teacherOf(d), `teacher@${DOMAIN[d]}`, d);
const asOronoAdmin = () => staff('cd-orono-admin', ORONO_ADMIN, 'orono');
const asSuperAdmin = () => staff('cd-super', SUPER_ADMIN, 'orono');
const asStudent = (d: District) =>
  testEnv
    .authenticatedContext(studentOf(d), {
      studentRole: true,
      classIds: ['class-101'],
      orgId: d,
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore() as unknown as Firestore;

const pollId = (d: District) => `${teacherOf(d)}_POLL1`;
const nextUpId = (d: District) => `${teacherOf(d)}_widget-1`;
const quizSession = (d: District) => `cd-${d}-quiz`;

function fixtures(d: District): Record<string, Record<string, unknown>> {
  const teacher = teacherOf(d);
  const student = studentOf(d);
  const now = Date.now();
  return {
    [`organizations/${d}/members/teacher@${DOMAIN[d]}`]: {
      email: `teacher@${DOMAIN[d]}`,
      orgId: d,
      roleId: 'teacher',
      status: 'active',
    },
    [`sessions/${teacher}`]: {
      id: teacher,
      isActive: true,
      code: `${d}-code`,
      frozen: false,
      createdAt: now,
      ...stampOf(d),
    },
    [`sessions/${teacher}/students/${student}`]: {
      pin: '1234',
      status: 'active',
      joinedAt: now,
      lastActive: now,
    },
    [`quiz_sessions/${quizSession(d)}`]: {
      teacherUid: teacher,
      classIds: ['class-101'],
      status: 'active',
      ...stampOf(d),
    },
    [`quiz_attempt_ledger/${quizSession(d)}__${student}`]: {
      quizId: 'quiz-1',
      studentUid: student,
      teacherUid: teacher,
      completedAttempts: 1,
      lastAttemptAt: now,
      lastSessionId: quizSession(d),
      ...stampOf(d),
    },
    [`poll_sessions/${pollId(d)}`]: {
      teacherUid: teacher,
      active: true,
      textQuestions: [0],
      ...stampOf(d),
    },
    [`poll_sessions/${pollId(d)}/answers/0_${student}`]: {
      questionIndex: 0,
      text: 'an answer',
      votedAt: now,
      ...stampOf(d),
    },
    [`poll_joins/${pollId(d)}__${student}`]: { sessionId: pollId(d) },
    [`poll_sessions/${pollId(d)}/hidden_words/q1`]: {
      words: ['word'],
      ...stampOf(d),
    },
    [`nextup_sessions/${nextUpId(d)}`]: {
      teacherUid: teacher,
      isActive: true,
      ...stampOf(d),
    },
    [`nextup_sessions/${nextUpId(d)}/entries/${student}`]: {
      name: 'Student',
      joinedAt: now,
      ...stampOf(d),
    },
    [`shared_activity_walls/${d}-wall-share`]: {
      id: `${d}-wall-share`,
      sessionId: `${teacher}_wall`,
      createdAt: 1,
      originalAuthor: teacher,
      revoked: true,
      ...stampOf(d),
    },
    [`shared_activity_walls/${d}-wall-share/comments/c1`]: {
      content: 'a comment',
    },
    [`users/${teacher}/rosters/roster-1/pin_index/p1`]: {
      pseudonym: student,
      orgId: 'classlink-org-sourced-id',
      ...(d === 'orono' ? {} : { districtId: d }),
    },
  };
}

const CHILD_DOCS: readonly [string, (d: District) => string][] = [
  ['live session', (d) => `sessions/${teacherOf(d)}`],
  [
    'live student record',
    (d) => `sessions/${teacherOf(d)}/students/${studentOf(d)}`,
  ],
  [
    'quiz attempt count',
    (d) => `quiz_attempt_ledger/${quizSession(d)}__${studentOf(d)}`,
  ],
  ['poll session', (d) => `poll_sessions/${pollId(d)}`],
  [
    'poll typed answer',
    (d) => `poll_sessions/${pollId(d)}/answers/0_${studentOf(d)}`,
  ],
  ['poll hidden words', (d) => `poll_sessions/${pollId(d)}/hidden_words/q1`],
  [
    'Next Up entry',
    (d) => `nextup_sessions/${nextUpId(d)}/entries/${studentOf(d)}`,
  ],
  ['revoked wall share', (d) => `shared_activity_walls/${d}-wall-share`],
  [
    'revoked wall share comment',
    (d) => `shared_activity_walls/${d}-wall-share/comments/c1`,
  ],
];

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    const writes: Promise<void>[] = [
      setDoc(doc(db, `admins/${ORONO_ADMIN}`), {
        source: 'organizationMembersSync',
        orgId: 'orono',
        roleId: 'domain_admin',
      }),
      setDoc(doc(db, `admins/${SUPER_ADMIN}`), { email: SUPER_ADMIN }),
      setDoc(doc(db, 'admin_settings/user_roles'), { roles: {} }),
      setDoc(doc(db, 'admin_settings/sign_in_allowlist'), { enabled: false }),
    ];
    for (const d of DISTRICTS)
      for (const [path, data] of Object.entries(fixtures(d)))
        writes.push(setDoc(doc(db, path), data));
    await Promise.all(writes);
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe("Orono's domain admin reads only Orono's child docs", () => {
  for (const [label, path] of CHILD_DOCS) {
    it(`reads Orono's ${label}, as today`, async () => {
      await assertSucceeds(getDoc(doc(asOronoAdmin(), path('orono'))));
    });
    it(`cannot read lakeview's ${label}`, async () => {
      await assertFails(getDoc(doc(asOronoAdmin(), path('lakeview'))));
    });
    it(`a super admin reads lakeview's ${label}`, async () => {
      await assertSucceeds(getDoc(doc(asSuperAdmin(), path('lakeview'))));
    });
  }
});

describe('pin_index reads its district from districtId, not the ClassLink orgId', () => {
  const pin = (d: District) =>
    `users/${teacherOf(d)}/rosters/roster-1/pin_index/p1`;
  it('the roster owner reads it', async () => {
    await assertSucceeds(getDoc(doc(asTeacher('lakeview'), pin('lakeview'))));
  });
  it("Orono's domain admin reads Orono's, as today", async () => {
    await assertSucceeds(getDoc(doc(asOronoAdmin(), pin('orono'))));
  });
  it("Orono's domain admin cannot read lakeview's", async () => {
    await assertFails(getDoc(doc(asOronoAdmin(), pin('lakeview'))));
  });
  it("a super admin reads lakeview's", async () => {
    await assertSucceeds(getDoc(doc(asSuperAdmin(), pin('lakeview'))));
  });
});

describe("an Orono admin lists a roster's pin_index", () => {
  const dir = (db: Firestore, d: District) =>
    collection(db, `users/${teacherOf(d)}/rosters/roster-1/pin_index`);
  const inDistrict = (db: Firestore, d: District) =>
    query(dir(db, d), where('districtId', '==', d));

  it('refuses a domain admin a list with no districtId filter', async () => {
    await assertFails(getDocs(dir(asOronoAdmin(), 'orono')));
    await assertFails(getDocs(dir(asOronoAdmin(), 'lakeview')));
  });
  it('allows a districtId filter on Orono, which matches none of its unstamped docs', async () => {
    const found = await assertSucceeds(
      getDocs(inDistrict(asOronoAdmin(), 'orono'))
    );
    expect(found.size).toBe(0);
  });
  it('refuses a districtId filter on another district', async () => {
    await assertFails(getDocs(inDistrict(asOronoAdmin(), 'lakeview')));
  });
  it('lets a hand-made admin list with or without the filter', async () => {
    await assertSucceeds(getDocs(dir(asSuperAdmin(), 'orono')));
    await assertSucceeds(getDocs(dir(asSuperAdmin(), 'lakeview')));
    await assertSucceeds(getDocs(inDistrict(asSuperAdmin(), 'lakeview')));
  });
});

describe('writers stamp the session district', () => {
  it('an Orono teacher starts a poll with no orgId, as today', async () => {
    await assertSucceeds(
      setDoc(
        doc(asTeacher('orono'), 'poll_sessions', `${teacherOf('orono')}_NEW1`),
        {
          teacherUid: teacherOf('orono'),
          active: false,
        }
      )
    );
  });
  it('a lakeview teacher cannot leave the district off a poll', async () => {
    await assertFails(
      setDoc(
        doc(
          asTeacher('lakeview'),
          'poll_sessions',
          `${teacherOf('lakeview')}_NEW1`
        ),
        {
          teacherUid: teacherOf('lakeview'),
          active: false,
        }
      )
    );
  });
  it('a lakeview teacher starts a poll stamped lakeview', async () => {
    await assertSucceeds(
      setDoc(
        doc(
          asTeacher('lakeview'),
          'poll_sessions',
          `${teacherOf('lakeview')}_NEW2`
        ),
        {
          teacherUid: teacherOf('lakeview'),
          active: false,
          orgId: 'lakeview',
        }
      )
    );
  });
  it('a lakeview teacher hides words only with the district stamp', async () => {
    const ref = doc(
      asTeacher('lakeview'),
      `poll_sessions/${pollId('lakeview')}/hidden_words/q2`
    );
    await assertFails(setDoc(ref, { words: ['x'] }));
    await assertSucceeds(setDoc(ref, { words: ['x'], orgId: 'lakeview' }));
  });
  it('a lakeview Next Up host stamps the session, an Orono host does not', async () => {
    const base = {
      teacherUid: '',
      sessionName: 'Line',
      activeDriveFileId: 'f',
      isActive: true,
      createdAt: 1,
      lastUpdated: 1,
    };
    await assertFails(
      setDoc(
        doc(
          asTeacher('lakeview'),
          'nextup_sessions',
          `${teacherOf('lakeview')}_w2`
        ),
        { ...base, teacherUid: teacherOf('lakeview') }
      )
    );
    await assertSucceeds(
      setDoc(
        doc(
          asTeacher('lakeview'),
          'nextup_sessions',
          `${teacherOf('lakeview')}_w3`
        ),
        { ...base, teacherUid: teacherOf('lakeview'), orgId: 'lakeview' }
      )
    );
    await assertSucceeds(
      setDoc(
        doc(asTeacher('orono'), 'nextup_sessions', `${teacherOf('orono')}_w2`),
        { ...base, teacherUid: teacherOf('orono') }
      )
    );
  });
  for (const d of DISTRICTS) {
    it(`a ${d} Next Up entry must carry its session's district`, async () => {
      const mine = doc(
        testEnv
          .authenticatedContext(`${studentOf(d)}-2`, {
            studentRole: true,
            orgId: d,
            firebase: { sign_in_provider: 'custom' },
          })
          .firestore() as unknown as Firestore,
        `nextup_sessions/${nextUpId(d)}/entries/${studentOf(d)}-2`
      );
      const other = d === 'orono' ? { orgId: 'lakeview' } : {};
      await assertFails(setDoc(mine, { name: 'S', joinedAt: 1, ...other }));
      await assertSucceeds(
        setDoc(mine, { name: 'S', joinedAt: 1, ...stampOf(d) })
      );
    });
    it(`a ${d} poll answer must carry its session's district`, async () => {
      const ref = doc(
        asStudent(d),
        `poll_sessions/${pollId(d)}/answers/0_${studentOf(d)}`
      );
      const other = d === 'orono' ? { orgId: 'lakeview' } : {};
      await assertFails(
        setDoc(ref, { questionIndex: 0, text: 'hi', votedAt: 1, ...other })
      );
      await assertSucceeds(
        setDoc(ref, { questionIndex: 0, text: 'hi', votedAt: 1, ...stampOf(d) })
      );
    });
  }
});

describe('list queries and later edits keep the district', () => {
  const lists: readonly [string, (d: District) => string][] = [
    ['poll typed answers', (d) => `poll_sessions/${pollId(d)}/answers`],
    ['poll hidden words', (d) => `poll_sessions/${pollId(d)}/hidden_words`],
    ['Next Up entries', (d) => `nextup_sessions/${nextUpId(d)}/entries`],
  ];
  for (const [label, path] of lists) {
    it(`Orono's domain admin lists Orono's ${label}, as today`, async () => {
      await assertSucceeds(getDocs(collection(asOronoAdmin(), path('orono'))));
    });
    it(`Orono's domain admin cannot list lakeview's ${label}`, async () => {
      await assertFails(getDocs(collection(asOronoAdmin(), path('lakeview'))));
    });
  }
  it("a wall share's author cannot drop or change its district", async () => {
    const ref = doc(
      asTeacher('lakeview'),
      'shared_activity_walls/lakeview-wall-share'
    );
    await assertFails(updateDoc(ref, { orgId: 'orono' }));
    await assertSucceeds(updateDoc(ref, { revoked: true }));
  });
});
