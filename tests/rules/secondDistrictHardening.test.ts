import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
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
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

type District = 'orono' | 'lakeview';
const DISTRICTS: readonly District[] = ['orono', 'lakeview'];
const DOMAIN: Record<District, string> = {
  orono: 'orono.k12.mn.us',
  lakeview: 'lakeview.k12.mn.us',
};
const SUPER_ADMIN = 'super.admin@orono.k12.mn.us';
const stampOf = (d: District) => (d === 'orono' ? {} : { orgId: d });
const teacherOf = (d: District) => `sd-${d}-teacher`;
const studentOf = (d: District) => `sd-${d}-student`;

let testEnv: RulesTestEnvironment;

const staff = (
  uid: string,
  email: string,
  orgId: string | null,
  extra: Record<string, unknown> = {}
): Firestore =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      ...(orgId ? { orgId } : {}),
      firebase: { sign_in_provider: 'google.com' },
      ...extra,
    })
    .firestore() as unknown as Firestore;
const asTeacher = (d: District) =>
  staff(teacherOf(d), `teacher@${DOMAIN[d]}`, d);
const asDomainAdmin = (d: District, extra: Record<string, unknown> = {}) =>
  staff(`sd-${d}-admin`, `admin@${DOMAIN[d]}`, d, extra);
const asSuperAdmin = () => staff('sd-super', SUPER_ADMIN, 'orono');
const asStudent = (d: District) =>
  testEnv
    .authenticatedContext(studentOf(d), {
      studentRole: true,
      classIds: ['class-101'],
      orgId: d,
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore() as unknown as Firestore;

const libraryItem = (id: string, uid: string, d: District) => ({
  id,
  kind: 'bank',
  title: 'Bank',
  questionCount: 1,
  status: 'published',
  everyone: true,
  targetBuildings: [],
  targetGrades: [],
  targetEmails: [`teacher@${DOMAIN[d]}`],
  gradeBuildings: [],
  syncGroupId: `${id}-group`,
  contentVersion: 1,
  createdAt: 1,
  updatedAt: 1,
  updatedBy: uid,
  ...stampOf(d),
});
const indexDoc = (base: string, d: District) =>
  `district_library_index/${d === 'orono' ? base : `${base}__${d}`}`;
const itemPath = (d: District) => `district_library/sd-${d}-item`;
const quizId = (d: District) => `sd-${d}-quiz`;
const videoId = (d: District) => `sd-${d}-video`;
const wallId = (d: District) => `${teacherOf(d)}_wall`;

const seed = (docs: Record<string, Record<string, unknown>>) =>
  testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    await Promise.all(
      Object.entries(docs).map(([path, data]) => setDoc(doc(db, path), data))
    );
  });

function fixtures(d: District): Record<string, Record<string, unknown>> {
  const teacher = teacherOf(d);
  const student = studentOf(d);
  const member = (role: string, roleId: string) => ({
    [`organizations/${d}/members/${role}@${DOMAIN[d]}`]: {
      email: `${role}@${DOMAIN[d]}`,
      orgId: d,
      roleId,
      status: 'active',
    },
  });
  return {
    ...member('teacher', 'teacher'),
    ...member('admin', 'domain_admin'),
    ...member('building', 'building_admin'),
    [`users/${teacher}/userProfile/profile`]: { selectedBuildings: [] },
    [itemPath(d)]: libraryItem(`sd-${d}-item`, `sd-${d}-admin`, d),
    [indexDoc('published', d)]: { items: {}, updatedAt: 1 },
    [indexDoc('folders', d)]: { folders: {}, updatedAt: 1 },
    [indexDoc('audiences', d)]: { folders: {}, updatedAt: 1 },
    [`nextup_sessions/${teacher}_w1`]: {
      teacherUid: teacher,
      isActive: true,
      ...stampOf(d),
    },
    [`shared_activity_walls/sd-${d}-share`]: {
      id: `sd-${d}-share`,
      originalAuthor: teacher,
      sessionId: wallId(d),
      createdAt: 1,
      ...stampOf(d),
    },
    [`poll_sessions/${teacher}_P1`]: {
      teacherUid: teacher,
      active: true,
      ...stampOf(d),
    },
    [`poll_sessions/${teacher}_P1/votes/0_v1`]: {
      questionIndex: 0,
      optionIndex: 0,
      votedAt: 1,
    },
    [`activity_wall_sessions/${wallId(d)}`]: {
      teacherUid: teacher,
      classIds: ['class-101'],
      ...stampOf(d),
    },
    [`activity_wall_sessions/${wallId(d)}/comments/c1`]: {
      authorUid: student,
      content: 'hi',
    },
    [`ai_usage/${teacher}_2026-12-31`]: { count: 1, ...stampOf(d) },
    [`users/${teacher}/rosters/r1/pin_index/p1`]: {
      pseudonym: student,
      ...(d === 'orono' ? {} : { districtId: d }),
    },
    [`quiz_sessions/${quizId(d)}`]: {
      teacherUid: teacher,
      classIds: ['class-101'],
      ...stampOf(d),
    },
    [`quiz_sessions/${quizId(d)}/responses/${student}`]: {
      studentUid: student,
      status: 'submitted',
    },
    [`quiz_sessions/${quizId(d)}/archived_responses/old`]: {
      studentUid: student,
      archivedBy: teacher,
    },
    [`video_activity_sessions/${videoId(d)}`]: {
      teacherUid: teacher,
      classIds: ['class-101'],
      ...stampOf(d),
    },
  };
}

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seed({
    ...fixtures('orono'),
    ...fixtures('lakeview'),
    [`admins/admin@${DOMAIN.orono}`]: {
      source: 'organizationMembersSync',
      orgId: 'orono',
      roleId: 'domain_admin',
    },
    [`admins/${SUPER_ADMIN}`]: { email: SUPER_ADMIN },
    'pl_roles/someone@orono.k12.mn.us': { role: 'author' },
    'pl_modules/m1': { status: 'draft', ownerEmail: 'a@orono.k12.mn.us' },
    'pl_assignments/a1': { emails: ['a@orono.k12.mn.us'] },
    'admin_settings/user_roles': { roles: {} },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe('admin lists stay inside the admin’s district (AB-514)', () => {
  const COLLECTIONS = [
    'nextup_sessions',
    'shared_activity_walls',
    'poll_sessions',
  ];
  for (const name of COLLECTIONS) {
    it(`Orono's domain admin lists ${name} only with their own district's filter`, async () => {
      const list = collection(asDomainAdmin('orono'), name);
      await assertFails(getDocs(list));
      await assertFails(getDocs(query(list, where('orgId', '==', 'lakeview'))));
      await assertSucceeds(getDocs(query(list, where('orgId', '==', 'orono'))));
    });
    it(`a super admin lists every district's ${name}`, async () => {
      await assertSucceeds(getDocs(collection(asSuperAdmin(), name)));
    });
  }

  it('teachers still list their own polls and wall shares', async () => {
    for (const d of DISTRICTS) {
      await assertSucceeds(
        getDocs(
          query(
            collection(asTeacher(d), 'poll_sessions'),
            where('teacherUid', '==', teacherOf(d))
          )
        )
      );
      await assertSucceeds(
        getDocs(
          query(
            collection(asTeacher(d), 'shared_activity_walls'),
            where('originalAuthor', '==', teacherOf(d))
          )
        )
      );
    }
  });

  it.each([
    'pl_roles',
    'pl_modules',
    'pl_assignments',
    'shared_boards',
    'shared_collections',
    'district_library',
  ])(
    "ZERO CHANGE: Orono's domain admin lists %s with no filter, with or without the claim",
    async (name) => {
      await assertSucceeds(getDocs(collection(asDomainAdmin('orono'), name)));
      await assertSucceeds(
        getDocs(
          collection(
            staff('sd-orono-admin', `admin@${DOMAIN.orono}`, null),
            name
          )
        )
      );
    }
  );

  it("Orono's own stamps and orgId filters pass before the lists are pinned", async () => {
    const own = where('orgId', '==', 'orono');
    const teacher = asTeacher('orono');
    const uid = teacherOf('orono');
    const soon = Date.now() + 86_400_000;
    const sub = {
      intendedMode: 'substitute',
      buildingId: 'orono-high-school',
      expiresAt: soon,
    };
    await assertSucceeds(
      setDoc(doc(teacher, 'shared_boards/sd-stamped'), {
        ...sub,
        originalAuthor: uid,
        originalAuthorName: 'Teacher',
        initialState: [],
        participants: {},
        orgId: 'orono',
      })
    );
    await assertSucceeds(
      setDoc(doc(teacher, 'shared_collections/sd-stamped'), {
        ...sub,
        hostUid: uid,
        hostDisplayName: 'Teacher',
        collection: { name: 'Sub plan' },
        boardIds: ['b1'],
        orgId: 'orono',
      })
    );
    for (const name of [
      'shared_boards',
      'shared_collections',
      'district_library',
    ])
      await assertSucceeds(
        getDocs(query(collection(asDomainAdmin('orono'), name), own))
      );
    for (const name of ['shared_boards', 'shared_collections'])
      await assertSucceeds(
        getDocs(
          query(
            collection(teacher, name),
            where('intendedMode', '==', 'substitute'),
            own
          )
        )
      );
    await assertSucceeds(
      getDocs(
        query(
          collection(teacher, 'district_library'),
          where('targetEmails', 'array-contains', `teacher@${DOMAIN.orono}`),
          where('status', '==', 'published'),
          own
        )
      )
    );
  });

  it("Orono's stamped library item stays editable by a client that sends no stamp", async () => {
    const admin = asDomainAdmin('orono');
    const ref = doc(admin, 'district_library/sd-stamped');
    await assertSucceeds(
      setDoc(ref, {
        ...libraryItem('sd-stamped', 'sd-orono-admin', 'orono'),
        orgId: 'orono',
      })
    );
    await assertSucceeds(
      updateDoc(ref, { title: 'X', updatedBy: 'sd-orono-admin' })
    );
  });

  it("Orono's domain admin lists comments on Orono's wall, not lakeview's", async () => {
    const comments = (d: District) =>
      getDocs(
        collection(
          asDomainAdmin('orono'),
          `activity_wall_sessions/${wallId(d)}/comments`
        )
      );
    await assertSucceeds(comments('orono'));
    await assertFails(comments('lakeview'));
  });

  it('AI usage and PIN index docs are read by id, not listed', async () => {
    const admin = asDomainAdmin('orono');
    const usage = (d: District) => `ai_usage/${teacherOf(d)}_2026-12-31`;
    const pins = (d: District) => `users/${teacherOf(d)}/rosters/r1/pin_index`;
    await assertSucceeds(getDoc(doc(admin, usage('orono'))));
    await assertSucceeds(getDoc(doc(admin, 'ai_usage/not-there')));
    await assertFails(getDoc(doc(admin, usage('lakeview'))));
    await assertFails(getDocs(collection(admin, 'ai_usage')));
    await assertSucceeds(getDocs(collection(asSuperAdmin(), 'ai_usage')));
    await assertSucceeds(getDoc(doc(admin, `${pins('orono')}/p1`)));
    await assertFails(getDocs(collection(admin, pins('lakeview'))));
    await assertSucceeds(
      getDocs(collection(asTeacher('lakeview'), pins('lakeview')))
    );
  });
});

describe('an admin cannot plant or move a doc into another district (AB-514)', () => {
  const KINDS: readonly [string, Record<string, unknown>][] = [
    ['nextup_sessions', { sessionName: 'Line' }],
    ['poll_sessions', { active: false }],
    ['activity_wall_sessions', { title: 'Wall' }],
  ];
  const OWN = {
    nextup_sessions: 'w1',
    poll_sessions: 'P1',
    activity_wall_sessions: 'wall',
  } as Record<string, string>;
  for (const [name, patch] of KINDS) {
    const fresh = (db: Firestore, orgId?: District) =>
      setDoc(doc(db, `${name}/${teacherOf('orono')}_new`), {
        teacherUid: teacherOf('orono'),
        ...patch,
        ...(orgId ? { orgId } : {}),
      });
    const ownPath = (d: District) => `${name}/${teacherOf(d)}_${OWN[name]}`;

    it(`${name}: Orono's domain admin creates for Orono only`, async () => {
      await assertFails(fresh(asDomainAdmin('orono'), 'lakeview'));
      await assertSucceeds(fresh(asDomainAdmin('orono')));
    });
    it(`${name}: a super admin creates for either district`, async () => {
      await assertSucceeds(fresh(asSuperAdmin(), 'lakeview'));
    });
    it(`${name}: Orono's domain admin edits Orono's and cannot move it`, async () => {
      const own = doc(asDomainAdmin('orono'), ownPath('orono'));
      await assertSucceeds(updateDoc(own, patch));
      await assertFails(updateDoc(own, { orgId: 'lakeview' }));
    });
    it(`${name}: Orono's domain admin cannot edit or claim lakeview's`, async () => {
      const theirs = doc(asDomainAdmin('orono'), ownPath('lakeview'));
      await assertFails(updateDoc(theirs, patch));
      await assertFails(updateDoc(theirs, { orgId: 'orono' }));
      await assertFails(deleteDoc(theirs));
    });
    it(`${name}: not even a super admin moves a doc to another district`, async () => {
      const theirs = doc(asSuperAdmin(), ownPath('lakeview'));
      await assertSucceeds(updateDoc(theirs, patch));
      await assertFails(updateDoc(theirs, { orgId: 'orono' }));
    });
  }

  it("Orono's domain admin clears votes on Orono's poll, not lakeview's", async () => {
    const vote = (d: District) =>
      doc(
        asDomainAdmin('orono'),
        `poll_sessions/${teacherOf(d)}_P1/votes/0_v1`
      );
    await assertSucceeds(deleteDoc(vote('orono')));
    await assertFails(deleteDoc(vote('lakeview')));
  });
});

describe('each district has its own District library (AB-915)', () => {
  const other = (d: District): District =>
    d === 'orono' ? 'lakeview' : 'orono';

  for (const d of DISTRICTS) {
    const mine = () => asDomainAdmin(d);
    const uid = `sd-${d}-admin`;

    it(`${d}'s domain admin creates, edits and deletes ${d}'s item`, async () => {
      const id = d === 'orono' ? 'sd-new' : `${d}__sd-new`;
      const ref = doc(mine(), `district_library/${id}`);
      await assertSucceeds(getDoc(ref));
      await assertSucceeds(setDoc(ref, libraryItem(id, uid, d)));
      await assertSucceeds(updateDoc(ref, { title: 'New', updatedBy: uid }));
      await assertSucceeds(deleteDoc(ref));
    });

    it(`${d}'s domain admin cannot create, move, edit, read or delete across districts`, async () => {
      const theirs = other(d);
      await assertFails(
        setDoc(
          doc(mine(), 'district_library/sd-plant'),
          libraryItem('sd-plant', uid, theirs)
        )
      );
      await assertFails(
        updateDoc(doc(mine(), itemPath(d)), {
          orgId: theirs,
          updatedBy: uid,
        })
      );
      const ref = doc(mine(), itemPath(theirs));
      await assertFails(getDoc(ref));
      await assertFails(updateDoc(ref, { title: 'X', updatedBy: uid }));
      await assertFails(updateDoc(ref, { orgId: d, updatedBy: uid }));
      await assertFails(deleteDoc(ref));
    });

    it(`a ${d} teacher reads and finds only ${d}'s item`, async () => {
      const db = asTeacher(d);
      await assertSucceeds(getDoc(doc(db, itemPath(d))));
      await assertFails(getDoc(doc(db, itemPath(other(d)))));
      const named = query(
        collection(db, 'district_library'),
        where('targetEmails', 'array-contains', `teacher@${DOMAIN[d]}`),
        where('status', '==', 'published')
      );
      await assertSucceeds(
        getDocs(d === 'orono' ? named : query(named, where('orgId', '==', d)))
      );
    });

    it(`${d}'s index docs stay in ${d}`, async () => {
      const theirs = other(d);
      for (const base of ['published', 'folders', 'audiences']) {
        const write = { updatedAt: 2 };
        await assertSucceeds(getDoc(doc(mine(), indexDoc(base, d))));
        await assertSucceeds(setDoc(doc(mine(), indexDoc(base, d)), write));
        await assertFails(getDoc(doc(mine(), indexDoc(base, theirs))));
        await assertFails(setDoc(doc(mine(), indexDoc(base, theirs)), write));
        const teacher = doc(asTeacher(d), indexDoc(base, d));
        await (base === 'audiences' ? assertFails : assertSucceeds)(
          getDoc(teacher)
        );
        await assertFails(setDoc(teacher, write));
        await assertFails(getDoc(doc(asTeacher(d), indexDoc(base, theirs))));
      }
      await assertFails(
        setDoc(doc(mine(), indexDoc('other', d)), { updatedAt: 2 })
      );
    });
  }

  it('lakeview lists only with a filter on its own district', async () => {
    const list = collection(asDomainAdmin('lakeview'), 'district_library');
    await assertFails(getDocs(list));
    await assertFails(getDocs(query(list, where('orgId', '==', 'orono'))));
    await assertSucceeds(
      getDocs(query(list, where('orgId', '==', 'lakeview')))
    );
  });

  it('a super admin reaches both districts’ items', async () => {
    for (const d of DISTRICTS)
      await assertSucceeds(
        updateDoc(doc(asSuperAdmin(), itemPath(d)), {
          title: 'X',
          updatedBy: 'sd-super',
        })
      );
    await assertSucceeds(
      getDocs(collection(asSuperAdmin(), 'district_library'))
    );
  });

  it('only a live, claimed domain admin of the district manages it', async () => {
    const refused = [
      staff('b', `building@${DOMAIN.lakeview}`, 'lakeview'),
      staff('a', `admin@${DOMAIN.lakeview}`, null),
      staff('a', `admin@${DOMAIN.lakeview}`, 'orono'),
      asDomainAdmin('lakeview', { email_verified: false }),
      asDomainAdmin('lakeview', { unlicensed: true }),
    ];
    for (const db of refused)
      await assertFails(
        setDoc(doc(db, indexDoc('folders', 'lakeview')), { updatedAt: 2 })
      );
    await seed({
      [`organizations/lakeview/members/admin@${DOMAIN.lakeview}`]: {
        roleId: 'domain_admin',
        status: 'inactive',
      },
    });
    await assertFails(
      deleteDoc(doc(asDomainAdmin('lakeview'), itemPath('lakeview')))
    );
  });
});

describe('writes carry the district stamp', () => {
  const LEDGERS = [
    ['quiz_attempt_ledger', 'quizId', quizId],
    ['video_activity_attempt_ledger', 'activityId', videoId],
  ] as const;
  for (const [ledger, key, sessionId] of LEDGERS)
    for (const d of DISTRICTS)
      it(`${ledger}: a ${d} student's count carries the session's district and keeps it`, async () => {
        const sid = sessionId(d);
        const ref = doc(asStudent(d), `${ledger}/${sid}__${studentOf(d)}`);
        const row = {
          [key]: 'template-1',
          studentUid: studentOf(d),
          teacherUid: teacherOf(d),
          completedAttempts: 1,
          lastAttemptAt: 1,
          lastSessionId: sid,
        };
        const wrong = d === 'orono' ? { orgId: 'lakeview' } : {};
        await assertFails(setDoc(ref, { ...row, ...wrong }));
        await assertSucceeds(setDoc(ref, { ...row, ...stampOf(d) }));
        await assertFails(
          updateDoc(ref, {
            completedAttempts: 2,
            lastAttemptAt: 2,
            orgId: d === 'orono' ? 'lakeview' : 'orono',
          })
        );
        await assertSucceeds(
          updateDoc(ref, { completedAttempts: 2, lastAttemptAt: 2 })
        );
      });

  for (const d of DISTRICTS) {
    it(`a ${d} live session carries its teacher's district`, async () => {
      const db = asTeacher(d);
      const wrong = d === 'orono' ? { orgId: 'lakeview' } : {};
      await seed({
        [`live_session_codes/SD${d}`]: { teacherUid: teacherOf(d) },
      });
      const live = doc(db, `sessions/${teacherOf(d)}`);
      const session = { isActive: true, frozen: false, code: `SD${d}` };
      await assertFails(setDoc(live, { ...session, ...wrong }));
      await assertSucceeds(setDoc(live, { ...session, ...stampOf(d) }));
      await assertFails(
        updateDoc(live, { orgId: d === 'orono' ? 'lakeview' : 'orono' })
      );
      await assertSucceeds(updateDoc(live, { frozen: true }));
    });

    it(`a ${d} wall share carries its author's district`, async () => {
      const ref = doc(asTeacher(d), 'shared_activity_walls/sd-new-share');
      const share = {
        id: 'sd-new-share',
        sessionId: wallId(d),
        originalAuthor: teacherOf(d),
        title: 'Wall',
        prompt: '',
        mode: 'text',
        identificationMode: 'anonymous',
        allowComments: false,
        allowCommentResponses: false,
        allowLikes: false,
        createdAt: 1,
        expiresAt: null,
      };
      const wrong = d === 'orono' ? { orgId: 'lakeview' } : {};
      await assertFails(setDoc(ref, { ...share, ...wrong }));
      await assertSucceeds(setDoc(ref, { ...share, ...stampOf(d) }));
    });
  }

  it("Orono's domain admin reaches the children of Orono's quiz sessions only", async () => {
    const db = asDomainAdmin('orono');
    const base = (d: District) => `quiz_sessions/${quizId(d)}`;
    const archive = (d: District) =>
      setDoc(doc(db, `${base(d)}/archived_responses/new`), {
        archivedBy: 'sd-orono-admin',
        archivedAt: 1,
        archiveReason: 'teacher-removed',
      });
    await assertSucceeds(archive('orono'));
    await assertFails(archive('lakeview'));
    for (const child of [
      `responses/${studentOf('orono')}`,
      'archived_responses/old',
    ]) {
      const theirs = child.replace('orono', 'lakeview');
      await assertSucceeds(getDoc(doc(db, `${base('orono')}/${child}`)));
      await assertFails(getDoc(doc(db, `${base('lakeview')}/${theirs}`)));
      await assertFails(deleteDoc(doc(db, `${base('lakeview')}/${theirs}`)));
      await assertSucceeds(deleteDoc(doc(db, `${base('orono')}/${child}`)));
    }
  });
});
