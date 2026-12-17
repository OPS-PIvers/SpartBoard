// Rules tests for district checks that follow the orgId claim: staff, deactivation and org membership use the caller's own
// district, a token without the claim falls back to the Orono check it always had, and Orono behaves exactly as before.
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  where,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-district-claim-checks-rules-test';
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

const ORONO = 'orono';
const D2 = 'district2';
const ORONO_TEACHER = 'teacher@orono.k12.mn.us';
const ORONO_GONE = 'gone@orono.k12.mn.us';
const D2_TEACHER = 'teacher@district2.example.org';
const D2_GONE = 'gone@district2.example.org';
const D2_STUDENT = 'kid@district2.example.org';
const D2_ADMIN = 'admin@district2.example.org';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] ?? '127.0.0.1',
      port: Number(
        process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] ?? '8080'
      ),
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

const member = (
  orgId: string,
  email: string,
  roleId: string,
  status = 'active'
) => ({
  email,
  orgId,
  roleId,
  status,
  buildingIds: [],
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const seeds: Array<[string, Record<string, unknown>]> = [
      [`organizations/${ORONO}`, { id: ORONO, name: 'Orono' }],
      [`organizations/${D2}`, { id: D2, name: 'District 2' }],
      [
        `organizations/${ORONO}/members/${ORONO_TEACHER}`,
        member(ORONO, ORONO_TEACHER, 'teacher'),
      ],
      [
        `organizations/${ORONO}/members/${ORONO_GONE}`,
        member(ORONO, ORONO_GONE, 'teacher', 'inactive'),
      ],
      [
        `organizations/${D2}/members/${D2_TEACHER}`,
        member(D2, D2_TEACHER, 'teacher'),
      ],
      [
        `organizations/${D2}/members/${D2_GONE}`,
        member(D2, D2_GONE, 'teacher', 'inactive'),
      ],
      [
        `organizations/${D2}/members/${D2_STUDENT}`,
        member(D2, D2_STUDENT, 'student'),
      ],
      [
        `organizations/${D2}/members/${D2_ADMIN}`,
        member(D2, D2_ADMIN, 'teacher'),
      ],
      [`admins/${D2_ADMIN}`, { email: D2_ADMIN }],
      [
        'grading_period_sets/orono-set',
        {
          name: 'Orono quarters',
          orgId: ORONO,
          buildingIds: [],
          periods: [],
          updatedAt: 1,
        },
      ],
      [
        'grading_period_sets/d2-set',
        {
          name: 'D2 quarters',
          orgId: D2,
          buildingIds: [],
          periods: [],
          updatedAt: 1,
        },
      ],
    ];
    for (const [path, data] of seeds) await setDoc(doc(db, path), data);
    for (const uid of [
      'orono-t',
      'orono-t-noclaim',
      'orono-gone',
      'orono-gone-noclaim',
      'd2-t',
      'd2-gone',
      'd2-gone-noclaim',
    ])
      await setDoc(doc(db, `users/${uid}/rosters/r1`), { name: 'Period 1' });
  });
});

const as = (uid: string, email: string, extra: Record<string, unknown> = {}) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
      ...extra,
    })
    .firestore();
const claim = (orgId: string) => ({ orgId });

describe('own user docs follow the district that deactivated the member', () => {
  it('ZERO CHANGE: an active Orono teacher reads and writes, with or without the claim', async () => {
    const withClaim = as('orono-t', ORONO_TEACHER, claim(ORONO));
    await assertSucceeds(getDoc(doc(withClaim, 'users/orono-t/rosters/r1')));
    await assertSucceeds(
      setDoc(doc(withClaim, 'users/orono-t/rosters/r2'), { name: 'P2' })
    );
    const noClaim = as('orono-t-noclaim', ORONO_TEACHER);
    await assertSucceeds(
      getDoc(doc(noClaim, 'users/orono-t-noclaim/rosters/r1'))
    );
    await assertSucceeds(
      setDoc(doc(noClaim, 'users/orono-t-noclaim/rosters/r2'), { name: 'P2' })
    );
  });

  it('ZERO CHANGE: a deactivated Orono teacher is shut out, with or without the claim', async () => {
    for (const [uid, db] of [
      ['orono-gone', as('orono-gone', ORONO_GONE, claim(ORONO))],
      ['orono-gone-noclaim', as('orono-gone-noclaim', ORONO_GONE)],
    ] as const) {
      await assertFails(getDoc(doc(db, `users/${uid}/rosters/r1`)));
      await assertFails(
        setDoc(doc(db, `users/${uid}/rosters/r2`), { name: 'P2' })
      );
    }
  });

  it('an active teacher in another district reads and writes their own docs', async () => {
    const db = as('d2-t', D2_TEACHER, claim(D2));
    await assertSucceeds(getDoc(doc(db, 'users/d2-t/rosters/r1')));
    await assertSucceeds(
      setDoc(doc(db, 'users/d2-t/rosters/r2'), { name: 'P2' })
    );
    await assertSucceeds(deleteDoc(doc(db, 'users/d2-t/rosters/r1')));
  });

  // Another district's deactivation reaches rules as the uid `deactivated` claim organizationMembersSync sets (and refresh tokens end).
  it('a teacher their own district deactivated is shut out of reads and writes', async () => {
    const db = as('d2-gone', D2_GONE, { ...claim(D2), deactivated: true });
    await assertFails(getDoc(doc(db, 'users/d2-gone/rosters/r1')));
    await assertFails(
      setDoc(doc(db, 'users/d2-gone/rosters/r2'), { name: 'P2' })
    );
    await assertFails(deleteDoc(doc(db, 'users/d2-gone/rosters/r1')));
  });

  it('until that claim lands, only the Orono member doc is read, as always', async () => {
    await assertSucceeds(
      getDoc(doc(as('d2-gone', D2_GONE, claim(D2)), 'users/d2-gone/rosters/r1'))
    );
    const db = as('d2-gone-noclaim', D2_GONE);
    await assertSucceeds(getDoc(doc(db, 'users/d2-gone-noclaim/rosters/r1')));
  });
});

describe('join codes and sessions need staff in the caller own district', () => {
  const code = (uid: string) => ({ teacherUid: uid, createdAt: 1 });

  it('ZERO CHANGE: Orono staff claim a code with or without the claim, and anyone signed in reads it', async () => {
    await assertSucceeds(
      setDoc(
        doc(as('orono-t', ORONO_TEACHER, claim(ORONO)), 'quiz_join_codes/ORO1'),
        code('orono-t')
      )
    );
    await assertSucceeds(
      setDoc(
        doc(as('orono-t-noclaim', ORONO_TEACHER), 'quiz_join_codes/ORO2'),
        code('orono-t-noclaim')
      )
    );
    await assertSucceeds(
      getDoc(doc(as('d2-t', D2_TEACHER, claim(D2)), 'quiz_join_codes/ORO1'))
    );
  });

  it('staff of another district claim a code once the claim is on the token', async () => {
    const db = as('d2-t', D2_TEACHER, claim(D2));
    await assertSucceeds(
      setDoc(doc(db, 'quiz_join_codes/DTWO1'), code('d2-t'))
    );
    await assertSucceeds(getDoc(doc(db, 'quiz_join_codes/DTWO1')));
  });

  it('without the claim, another district staff member gets only what they had before (nothing)', async () => {
    await assertFails(
      setDoc(
        doc(as('d2-t-noclaim', D2_TEACHER), 'quiz_join_codes/DTWO2'),
        code('d2-t-noclaim')
      )
    );
  });

  it('SECURITY: a Google-signed-in student carrying the claim is never staff', async () => {
    await assertFails(
      setDoc(
        doc(as('d2-kid', D2_STUDENT, claim(D2)), 'quiz_join_codes/KID1'),
        code('d2-kid')
      )
    );
  });

  it('SECURITY: deactivated and unlicensed callers claim no code', async () => {
    await assertFails(
      setDoc(
        doc(as('d2-gone', D2_GONE, claim(D2)), 'quiz_join_codes/GONE1'),
        code('d2-gone')
      )
    );
    await assertFails(
      setDoc(
        doc(
          as('d2-t', D2_TEACHER, { ...claim(D2), unlicensed: true }),
          'quiz_join_codes/UNL1'
        ),
        code('d2-t')
      )
    );
  });
});

describe('org membership is pinned to the claimed district', () => {
  it('ZERO CHANGE: an Orono teacher reads Orono with or without the claim', async () => {
    await assertSucceeds(
      getDoc(
        doc(
          as('orono-t', ORONO_TEACHER, claim(ORONO)),
          `organizations/${ORONO}`
        )
      )
    );
    await assertSucceeds(
      getDoc(
        doc(as('orono-t-noclaim', ORONO_TEACHER), `organizations/${ORONO}`)
      )
    );
    await assertSucceeds(
      getDoc(
        doc(
          as('orono-t', ORONO_TEACHER, claim(ORONO)),
          'grading_period_sets/orono-set'
        )
      )
    );
  });

  it('a teacher in another district reads their own district, never Orono', async () => {
    const db = as('d2-t', D2_TEACHER, claim(D2));
    await assertSucceeds(getDoc(doc(db, `organizations/${D2}`)));
    await assertSucceeds(getDoc(doc(db, 'grading_period_sets/d2-set')));
    await assertFails(getDoc(doc(db, `organizations/${ORONO}`)));
    await assertFails(getDoc(doc(db, 'grading_period_sets/orono-set')));
  });

  it('SECURITY: an unlicensed district is no member of anything', async () => {
    const db = as('d2-t', D2_TEACHER, { ...claim(D2), unlicensed: true });
    await assertFails(getDoc(doc(db, `organizations/${D2}`)));
    await assertFails(getDoc(doc(db, 'grading_period_sets/d2-set')));
  });

  it("SECURITY: another district's admin writes org-scoped settings only for their own district", async () => {
    const db = as('d2-admin', D2_ADMIN, claim(D2));
    const set = (orgId: string) => ({
      name: 'Q',
      orgId,
      buildingIds: [],
      periods: [],
      updatedAt: 2,
    });
    await assertSucceeds(
      setDoc(doc(db, 'grading_period_sets/d2-new'), set(D2))
    );
    await assertFails(
      setDoc(doc(db, 'grading_period_sets/orono-new'), set(ORONO))
    );
    await assertFails(deleteDoc(doc(db, 'grading_period_sets/orono-set')));
    await assertSucceeds(deleteDoc(doc(db, 'grading_period_sets/d2-set')));
  });
});

describe('admins keep district-wide docs in their own district', () => {
  const ORONO_DOMAIN_ADMIN = 'da@orono.k12.mn.us';
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `admins/${ORONO_DOMAIN_ADMIN}`), {
        source: 'organizationMembersSync',
        orgId: ORONO,
        roleId: 'domain_admin',
      });
      await setDoc(
        doc(db, `organizations/${ORONO}/members/${ORONO_DOMAIN_ADMIN}`),
        member(ORONO, ORONO_DOMAIN_ADMIN, 'domain_admin')
      );
      await setDoc(doc(db, 'building_guided_learning/orono-high'), {
        sets: [],
      });
      await setDoc(doc(db, 'building_guided_learning/d2-high'), {
        orgId: D2,
        sets: [],
      });
    });
  });
  const admin = () => as('da', ORONO_DOMAIN_ADMIN, claim(ORONO));

  it('ZERO CHANGE: an Orono domain admin reads and edits Orono building guides', async () => {
    await assertSucceeds(
      getDoc(doc(admin(), 'building_guided_learning/orono-high'))
    );
    await assertSucceeds(
      setDoc(doc(admin(), 'building_guided_learning/orono-high'), { sets: [1] })
    );
    await assertSucceeds(
      setDoc(doc(admin(), 'building_guided_learning/new-orono'), { sets: [] })
    );
    await assertSucceeds(
      deleteDoc(doc(admin(), 'building_guided_learning/orono-high'))
    );
  });

  it('ZERO CHANGE: Orono lists building guides and the index with no district filter', async () => {
    await assertSucceeds(
      getDocs(collection(admin(), 'building_guided_learning'))
    );
    await assertSucceeds(
      getDocs(collection(admin(), 'building_guided_learning_index'))
    );
    const noClaim = as('da', ORONO_DOMAIN_ADMIN);
    await assertSucceeds(
      getDocs(collection(noClaim, 'building_guided_learning'))
    );
  });

  it('SECURITY: an Orono domain admin neither reads nor moves docs into another district', async () => {
    await assertFails(getDoc(doc(admin(), 'building_guided_learning/d2-high')));
    await assertFails(
      setDoc(doc(admin(), 'building_guided_learning/orono-high'), {
        orgId: D2,
        sets: [],
      })
    );
    await assertFails(
      setDoc(doc(admin(), 'building_guided_learning/new-d2'), {
        orgId: D2,
        sets: [],
      })
    );
    await assertFails(
      setDoc(doc(admin(), 'building_guided_learning_tours/new-d2'), {
        orgId: D2,
        sets: [],
      })
    );
    await assertFails(
      deleteDoc(doc(admin(), 'building_guided_learning/d2-high'))
    );
    await assertFails(
      setDoc(doc(admin(), 'building_guided_learning/d2-high'), {
        orgId: ORONO,
        sets: [],
      })
    );
  });

  it("a second district's synced admin creates, reads, edits and deletes its own building guides", async () => {
    const D2_SYNCED_ADMIN = 'da@district2.example.org';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `admins/${D2_SYNCED_ADMIN}`), {
        source: 'organizationMembersSync',
        orgId: D2,
        roleId: 'domain_admin',
      });
      await setDoc(
        doc(db, `organizations/${D2}/members/${D2_SYNCED_ADMIN}`),
        member(D2, D2_SYNCED_ADMIN, 'domain_admin')
      );
    });
    const d2 = as('d2-da', D2_SYNCED_ADMIN, claim(D2));
    await assertSucceeds(
      setDoc(doc(d2, 'building_guided_learning/d2-new'), {
        orgId: D2,
        sets: [],
      })
    );
    await assertSucceeds(getDoc(doc(d2, 'building_guided_learning/d2-new')));
    await assertSucceeds(
      setDoc(doc(d2, 'building_guided_learning/d2-high'), {
        orgId: D2,
        sets: [1],
      })
    );
    await assertSucceeds(deleteDoc(doc(d2, 'building_guided_learning/d2-new')));
    // Orono's docs and Orono-stamped (or unstamped) creates stay out of reach.
    await assertFails(getDoc(doc(d2, 'building_guided_learning/orono-high')));
    await assertFails(
      setDoc(doc(d2, 'building_guided_learning/orono-high'), {
        orgId: D2,
        sets: [],
      })
    );
    await assertFails(
      deleteDoc(doc(d2, 'building_guided_learning/orono-high'))
    );
    await assertFails(
      setDoc(doc(d2, 'building_guided_learning/new-orono'), { sets: [] })
    );
    await assertFails(
      setDoc(doc(d2, 'building_guided_learning/d2-high'), {
        orgId: ORONO,
        sets: [],
      })
    );
  });

  it("SECURITY: a second district's admin lists only its own district's tours, and Orono still lists unfiltered (AB-526)", async () => {
    const D2_SYNCED_ADMIN = 'da@district2.example.org';
    // An Orono-claim admin off the Orono domain fails isDistrictStaff(), so it lists through adminDistrictDoc({}).
    const ORONO_NON_STAFF_ADMIN = 'oronoadmin@partner.example.org';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `admins/${D2_SYNCED_ADMIN}`), {
        source: 'organizationMembersSync',
        orgId: D2,
        roleId: 'domain_admin',
      });
      await setDoc(
        doc(db, `organizations/${D2}/members/${D2_SYNCED_ADMIN}`),
        member(D2, D2_SYNCED_ADMIN, 'domain_admin')
      );
      await setDoc(doc(db, `admins/${ORONO_NON_STAFF_ADMIN}`), {
        source: 'organizationMembersSync',
        orgId: ORONO,
        roleId: 'domain_admin',
      });
      await setDoc(doc(db, 'building_guided_learning_tours/orono-tour'), {
        sets: [],
      });
      await setDoc(doc(db, 'building_guided_learning_tours/d2-tour'), {
        orgId: D2,
        sets: [],
      });
    });
    const tours = (db: ReturnType<typeof admin>) =>
      collection(db, 'building_guided_learning_tours');
    const d2 = as('d2-da', D2_SYNCED_ADMIN, claim(D2));
    await assertFails(getDocs(tours(d2)));
    await assertFails(getDocs(query(tours(d2), where('orgId', '==', ORONO))));
    await assertSucceeds(getDocs(query(tours(d2), where('orgId', '==', D2))));
    await assertSucceeds(getDocs(tours(admin())));
    await assertSucceeds(getDocs(tours(as('da', ORONO_DOMAIN_ADMIN))));
    await assertSucceeds(
      getDocs(tours(as('o-da', ORONO_NON_STAFF_ADMIN, claim(ORONO))))
    );
  });

  it("a second district's admin reads a missing building guide in a save's transaction; its teacher can't", async () => {
    const D2_SYNCED_ADMIN = 'da@district2.example.org';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `admins/${D2_SYNCED_ADMIN}`), {
        source: 'organizationMembersSync',
        orgId: D2,
        roleId: 'domain_admin',
      });
      await setDoc(
        doc(db, `organizations/${D2}/members/${D2_SYNCED_ADMIN}`),
        member(D2, D2_SYNCED_ADMIN, 'domain_admin')
      );
    });
    const d2 = as('d2-da', D2_SYNCED_ADMIN, claim(D2));
    await assertSucceeds(
      getDoc(doc(d2, 'building_guided_learning/d2-missing'))
    );
    await assertSucceeds(
      runTransaction(d2, async (tx) => {
        const ref = doc(d2, 'building_guided_learning/d2-missing');
        await tx.get(ref);
        tx.set(ref, { orgId: D2, sets: [] });
      })
    );
    const teacher = as('d2-t', D2_TEACHER, claim(D2));
    await assertFails(
      getDoc(doc(teacher, 'building_guided_learning/d2-other-missing'))
    );
    await assertFails(
      runTransaction(teacher, async (tx) => {
        await tx.get(doc(teacher, 'building_guided_learning/d2-other-missing'));
      })
    );
  });
});

describe('an admin with no orgId claim yet counts as Orono only on an Orono address (AB-524)', () => {
  const ORONO_DOMAIN_ADMIN = 'da@orono.k12.mn.us';
  // A district-2 address the sync mirrored, before resolveOrgForUser mints its claim or its token refreshes.
  const D2_SYNCED_ADMIN = 'da@district2.example.org';
  const D2_ORONO_ROLE_ADMIN = 'oronorole@district2.example.org';
  const HAND_MADE = 'paul@district2.example.org';
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const seeds: Array<[string, Record<string, unknown>]> = [
        [
          `admins/${ORONO_DOMAIN_ADMIN}`,
          {
            source: 'organizationMembersSync',
            orgId: ORONO,
            roleId: 'domain_admin',
          },
        ],
        [
          `organizations/${ORONO}/members/${ORONO_DOMAIN_ADMIN}`,
          member(ORONO, ORONO_DOMAIN_ADMIN, 'domain_admin'),
        ],
        [
          `admins/${D2_SYNCED_ADMIN}`,
          {
            source: 'organizationMembersSync',
            orgId: D2,
            roleId: 'domain_admin',
          },
        ],
        [
          `organizations/${D2}/members/${D2_SYNCED_ADMIN}`,
          member(D2, D2_SYNCED_ADMIN, 'domain_admin'),
        ],
        [
          `admins/${D2_ORONO_ROLE_ADMIN}`,
          {
            source: 'organizationMembersSync',
            orgId: ORONO,
            roleId: 'domain_admin',
          },
        ],
        [`admins/${HAND_MADE}`, { email: HAND_MADE }],
        ['building_guided_learning/orono-high', { sets: [] }],
        ['building_guided_learning_tours/orono-tour', { sets: [] }],
        [
          'building_guided_learning/orono-high/review/notes',
          { text: 'Orono notes' },
        ],
        ['building_guided_learning/d2-high', { orgId: D2, sets: [] }],
        [
          'district_library/orono-item',
          { title: 'Orono item', status: 'published' },
        ],
        ['district_library_index/audiences', { audiences: [] }],
        ['quiz_sessions/orono-qs', { teacherUid: 'orono-t', classIds: [] }],
        [
          'quiz_sessions/orono-qs/responses/kid-1',
          { studentUid: 'kid-1', score: 1 },
        ],
      ];
      for (const [path, data] of seeds) await setDoc(doc(db, path), data);
    });
  });

  it('ZERO CHANGE: an Orono domain admin with no claim reads, lists and edits Orono building guides', async () => {
    const db = as('da', ORONO_DOMAIN_ADMIN);
    await assertSucceeds(
      getDoc(doc(db, 'building_guided_learning/orono-high'))
    );
    await assertSucceeds(getDocs(collection(db, 'building_guided_learning')));
    await assertSucceeds(
      getDoc(doc(db, 'building_guided_learning/orono-high/review/notes'))
    );
    await assertSucceeds(getDoc(doc(db, 'district_library/orono-item')));
    // isSiteAdmin() on a single doc, and docSiteAdmin() on an Orono teacher's quiz session.
    await assertSucceeds(getDoc(doc(db, 'district_library_index/audiences')));
    await assertSucceeds(
      getDoc(doc(db, 'quiz_sessions/orono-qs/responses/kid-1'))
    );
    await assertSucceeds(
      setDoc(doc(db, 'building_guided_learning/orono-high'), { sets: [1] })
    );
    await assertSucceeds(
      setDoc(doc(db, 'building_guided_learning/new-orono'), { sets: [] })
    );
    await assertSucceeds(
      setDoc(doc(db, 'building_guided_learning_tours/orono-tour'), {
        sets: [1],
      })
    );
    await assertSucceeds(
      deleteDoc(doc(db, 'building_guided_learning/orono-high'))
    );
  });

  for (const [label, email] of [
    ["a second district's synced admin", D2_SYNCED_ADMIN],
    [
      'a second-district address holding an Orono admin role',
      D2_ORONO_ROLE_ADMIN,
    ],
  ] as const) {
    it(`SECURITY: ${label} with no claim reaches no Orono doc`, async () => {
      const db = as('d2-noclaim', email);
      await assertFails(getDoc(doc(db, 'building_guided_learning/orono-high')));
      await assertFails(getDocs(collection(db, 'building_guided_learning')));
      await assertFails(
        getDocs(collection(db, 'building_guided_learning_index'))
      );
      await assertFails(
        getDocs(collection(db, 'building_guided_learning_tours'))
      );
      await assertFails(
        getDoc(doc(db, 'building_guided_learning/orono-high/review/notes'))
      );
      await assertFails(getDoc(doc(db, 'district_library/orono-item')));
      await assertFails(getDoc(doc(db, 'district_library_index/audiences')));
      await assertFails(
        getDoc(doc(db, 'quiz_sessions/orono-qs/responses/kid-1'))
      );
      await assertFails(
        setDoc(doc(db, 'building_guided_learning/orono-high'), { sets: [1] })
      );
      await assertFails(
        setDoc(doc(db, 'building_guided_learning/new-orono'), { sets: [] })
      );
      await assertFails(
        setDoc(doc(db, 'building_guided_learning_tours/orono-tour'), {
          sets: [1],
        })
      );
      await assertFails(
        deleteDoc(doc(db, 'building_guided_learning/orono-high'))
      );
      // Their own district's docs wait for the claim too.
      await assertFails(getDoc(doc(db, 'building_guided_learning/d2-high')));
    });
  }

  it('once the claim lands, the synced admin reaches its own district and still not Orono', async () => {
    const db = as('d2-da', D2_SYNCED_ADMIN, claim(D2));
    await assertSucceeds(getDoc(doc(db, 'building_guided_learning/d2-high')));
    await assertFails(getDoc(doc(db, 'building_guided_learning/orono-high')));
  });

  it('ZERO CHANGE: a hand-made admin on any address keeps every district with no claim', async () => {
    const db = as('paul', HAND_MADE);
    await assertSucceeds(
      getDoc(doc(db, 'building_guided_learning/orono-high'))
    );
    await assertSucceeds(getDoc(doc(db, 'building_guided_learning/d2-high')));
    await assertSucceeds(getDocs(collection(db, 'building_guided_learning')));
    await assertSucceeds(
      getDocs(collection(db, 'building_guided_learning_tours'))
    );
    await assertSucceeds(
      setDoc(doc(db, 'building_guided_learning/orono-high'), { sets: [1] })
    );
  });
});

describe('student class pages and project runs stay in the district', () => {
  const ORONO_KID = { studentRole: true, classIds: ['c1'], orgId: ORONO };
  const D2_KID = { studentRole: true, classIds: ['c1'], orgId: D2 };
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'class_pages/c1/teachers/orono-t'), {
        courseName: 'Orono',
      });
      await setDoc(doc(db, 'class_pages/c1/teachers/d2-t'), {
        courseName: 'D2',
        orgId: D2,
      });
      await setDoc(doc(db, 'project_runs/orono-t_r1'), {
        teacherUid: 'orono-t',
        classIds: ['c1'],
      });
      await setDoc(doc(db, 'project_runs/d2-t_r1'), {
        teacherUid: 'd2-t',
        classIds: ['c1'],
        orgId: D2,
      });
    });
  });
  const kid = (extra: Record<string, unknown>) =>
    testEnv.authenticatedContext('kid', extra).firestore();

  it('ZERO CHANGE: an Orono student reads and lists Orono copies and runs', async () => {
    const db = kid(ORONO_KID);
    await assertSucceeds(getDoc(doc(db, 'class_pages/c1/teachers/orono-t')));
    await assertSucceeds(getDoc(doc(db, 'project_runs/orono-t_r1')));
    await assertSucceeds(getDocs(collection(db, 'class_pages/c1/teachers')));
    await assertSucceeds(
      getDocs(
        query(
          collection(db, 'project_runs'),
          where('classIds', 'array-contains-any', ['c1'])
        )
      )
    );
    const noClaim = kid({ studentRole: true, classIds: ['c1'] });
    await assertSucceeds(
      getDoc(doc(noClaim, 'class_pages/c1/teachers/orono-t'))
    );
    await assertSucceeds(getDoc(doc(noClaim, 'project_runs/orono-t_r1')));
  });

  it("SECURITY: a student never reads another district's copy or run with the same class id", async () => {
    const orono = kid(ORONO_KID);
    await assertFails(getDoc(doc(orono, 'class_pages/c1/teachers/d2-t')));
    await assertFails(getDoc(doc(orono, 'project_runs/d2-t_r1')));
    const d2 = kid(D2_KID);
    await assertFails(getDoc(doc(d2, 'class_pages/c1/teachers/orono-t')));
    await assertFails(getDoc(doc(d2, 'project_runs/orono-t_r1')));
  });

  it('a student outside Orono reads and lists their own district with the orgId filter', async () => {
    const d2 = kid(D2_KID);
    await assertSucceeds(getDoc(doc(d2, 'class_pages/c1/teachers/d2-t')));
    await assertSucceeds(getDoc(doc(d2, 'project_runs/d2-t_r1')));
    await assertSucceeds(
      getDocs(
        query(
          collection(d2, 'class_pages/c1/teachers'),
          where('orgId', '==', D2)
        )
      )
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(d2, 'project_runs'),
          where('classIds', 'array-contains-any', ['c1']),
          where('orgId', '==', D2)
        )
      )
    );
    await assertFails(getDocs(collection(d2, 'class_pages/c1/teachers')));
    await assertFails(
      getDocs(
        query(
          collection(d2, 'project_runs'),
          where('classIds', 'array-contains-any', ['c1'])
        )
      )
    );
  });
});

describe('new shares and synced groups carry the author district', () => {
  const share = (extra: Record<string, unknown> = {}) => ({
    title: 'Quiz',
    originalAuthor: 'author',
    ...extra,
  });
  it('ZERO CHANGE: an Orono teacher creates an unstamped share, with or without the claim', async () => {
    await assertSucceeds(
      setDoc(
        doc(as('author', ORONO_TEACHER, claim(ORONO)), 'shared_quizzes/s1'),
        share()
      )
    );
    await assertSucceeds(
      setDoc(doc(as('author', ORONO_TEACHER), 'shared_quizzes/s2'), share())
    );
  });

  it('SECURITY: an author never moves a share to another district', async () => {
    const d2 = as('author', D2_TEACHER, claim(D2));
    await assertSucceeds(
      setDoc(doc(d2, 'shared_quizzes/m1'), share({ orgId: D2 }))
    );
    await assertSucceeds(
      setDoc(doc(d2, 'shared_quizzes/m1'), share({ orgId: D2, title: 'New' }))
    );
    await assertFails(setDoc(doc(d2, 'shared_quizzes/m1'), share()));
    const orono = as('author', ORONO_TEACHER, claim(ORONO));
    await assertSucceeds(setDoc(doc(orono, 'shared_quizzes/m2'), share()));
    await assertSucceeds(
      setDoc(doc(orono, 'shared_quizzes/m2'), share({ title: 'New' }))
    );
    await assertFails(
      setDoc(doc(orono, 'shared_quizzes/m2'), share({ orgId: D2 }))
    );
  });

  it('a teacher in another district creates a share only stamped with their own district', async () => {
    const d2 = as('author', D2_TEACHER, claim(D2));
    await assertSucceeds(
      setDoc(doc(d2, 'shared_quizzes/s3'), share({ orgId: D2 }))
    );
    await assertFails(setDoc(doc(d2, 'shared_quizzes/s4'), share()));
    await assertFails(
      setDoc(
        doc(as('author', ORONO_TEACHER, claim(ORONO)), 'shared_quizzes/s5'),
        share({ orgId: D2 })
      )
    );
  });
});

describe('rubric share links stay in the sharer district', () => {
  const rubric = (extra: Record<string, unknown> = {}) => ({
    title: 'Essay',
    criteria: [],
    originalAuthor: 'author',
    sharedAt: 1,
    ...extra,
  });
  it('ZERO CHANGE: an Orono teacher shares unstamped and Orono reads it', async () => {
    const orono = as('author', ORONO_TEACHER, claim(ORONO));
    await assertSucceeds(setDoc(doc(orono, 'shared_rubrics/r1'), rubric()));
    await assertSucceeds(
      getDoc(doc(as('other', ORONO_TEACHER), 'shared_rubrics/r1'))
    );
  });
  it('another district shares stamped, and only that district opens it', async () => {
    const d2 = as('author', D2_TEACHER, claim(D2));
    await assertFails(setDoc(doc(d2, 'shared_rubrics/r2'), rubric()));
    await assertSucceeds(
      setDoc(doc(d2, 'shared_rubrics/r3'), rubric({ orgId: D2 }))
    );
    await assertSucceeds(getDoc(doc(d2, 'shared_rubrics/r3')));
    await assertFails(
      getDoc(doc(as('o', ORONO_TEACHER, claim(ORONO)), 'shared_rubrics/r3'))
    );
  });
});
