import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  doc,
  collection,
  query,
  where,
  getDocs,
  documentId,
} from 'firebase/firestore';
import {
  NOT_STAFF_DISTRICT_EMAILS,
  seedDistrictStaff,
} from './districtStaffSeed';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const SHARE_ID = 'col-share-rules-test';
const BOARD_ID = 'board-snap-1';

const HOST_UID = 'host-uid-sc';
const HOST_EMAIL = 'host@orono.k12.mn.us';

const ORONO_UID = 'orono-teacher-uid';
const ORONO_EMAIL = 'teacher@orono.k12.mn.us';

const EXTERNAL_UID = 'external-teacher-uid';
const EXTERNAL_EMAIL = 'external@example.com';

const ADMIN_UID = 'admin-uid-sc';
const ADMIN_EMAIL = 'admin@orono.k12.mn.us';

let testEnv: RulesTestEnvironment;

const asUnauth = () => testEnv.unauthenticatedContext().firestore();

const asHost = () =>
  testEnv
    .authenticatedContext(HOST_UID, { email: HOST_EMAIL, email_verified: true })
    .firestore();

const asOronoTeacher = () =>
  testEnv
    .authenticatedContext(ORONO_UID, {
      email: ORONO_EMAIL,
      email_verified: true,
    })
    .firestore();

const asUnverifiedOronoImpersonator = () =>
  testEnv
    .authenticatedContext('unverified-orono-impersonator-uid-sc', {
      email: ORONO_EMAIL,
      email_verified: false,
    })
    .firestore();

const asExternalTeacher = () =>
  testEnv
    .authenticatedContext(EXTERNAL_UID, { email: EXTERNAL_EMAIL })
    .firestore();

const asAdmin = () =>
  testEnv
    .authenticatedContext(ADMIN_UID, {
      email: ADMIN_EMAIL,
      email_verified: true,
    })
    .firestore();

const asSpoofedEmail = () =>
  testEnv
    .authenticatedContext('spoofed-uid-sc', {
      email: 'x@evil.com@orono.k12.mn.us',
    })
    .firestore();

const NOW_MS = Date.now();
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

const copyShareDoc = (overrides: Record<string, unknown> = {}) => ({
  hostUid: HOST_UID,
  boardIds: ['board-1', 'board-2'],
  collection: { name: 'My Collection', id: 'col-abc' },
  intendedMode: 'copy',
  createdAt: NOW_MS,
  ...overrides,
});

const subShareDoc = (overrides: Record<string, unknown> = {}) => ({
  hostUid: HOST_UID,
  boardIds: ['board-1'],
  collection: { name: 'Sub Collection', id: 'col-xyz' },
  intendedMode: 'substitute',
  buildingId: 'ohs',
  expiresAt: NOW_MS + FOURTEEN_DAYS_MS - 60_000, // 1 minute under the cap
  createdAt: NOW_MS,
  ...overrides,
});

const boardSnapshotDoc = (boardId: string = BOARD_ID) => ({
  boardId,
  dashboard: {
    id: boardId,
    name: `Board ${boardId}`,
    background: 'bg-slate-800',
    widgets: [],
    createdAt: 0,
  },
});

const sharePath = `shared_collections/${SHARE_ID}`;
const boardPath = `shared_collections/${SHARE_ID}/boards/${BOARD_ID}`;
const contentPath = `shared_collections/${SHARE_ID}/content/drawing_w1`;
const keyPath = `shared_collections/${SHARE_ID}/keys/quiz_q1`;

const contentDoc = () => ({
  kind: 'drawing',
  itemId: 'w1',
  bundledAt: NOW_MS,
  payload: { pages: [] },
});

const keyDoc = () => ({
  kind: 'quiz',
  itemId: 'q1',
  bundledAt: NOW_MS,
  payload: { questions: [] },
});

const namedSubShareDoc = (overrides: Record<string, unknown> = {}) =>
  subShareDoc({ subEmails: [ORONO_EMAIL], ...overrides });

const UNNAMED_SUB_UID = 'unnamed-orono-sub-uid';
const UNNAMED_SUB_EMAIL = 'someone.else@orono.k12.mn.us';

const asUnnamedOronoSub = () =>
  testEnv
    .authenticatedContext(UNNAMED_SUB_UID, {
      email: UNNAMED_SUB_EMAIL,
      email_verified: true,
    })
    .firestore();

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `admins/${ADMIN_EMAIL}`), {
      email: ADMIN_EMAIL,
    });
    await seedDistrictStaff(ctx.firestore(), [
      ORONO_EMAIL,
      HOST_EMAIL,
      UNNAMED_SUB_EMAIL,
      'sub@orono.k12.mn.us',
      'ohssub@orono.k12.mn.us',
    ]);
  });
});

describe('shared_collections — read, unauthenticated', () => {
  it('anonymous read fails on any share doc', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), copyShareDoc());
    });
    await assertFails(getDoc(doc(asUnauth(), sharePath)));
  });
});

describe('shared_collections — read, copy share', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), copyShareDoc());
    });
  });

  it('non-host authed teacher can read a copy-mode share', async () => {
    await assertSucceeds(getDoc(doc(asExternalTeacher(), sharePath)));
  });
});

describe('shared_collections — read, substitute share', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
    });
  });

  it('non-Orono email is denied on substitute share', async () => {
    await assertFails(getDoc(doc(asExternalTeacher(), sharePath)));
  });

  it('Orono email is allowed on substitute share', async () => {
    await assertSucceeds(getDoc(doc(asOronoTeacher(), sharePath)));
  });

  it('a student or non-staff district account is denied on substitute share', async () => {
    for (const email of NOT_STAFF_DISTRICT_EMAILS) {
      const db = testEnv
        .authenticatedContext(`not-staff-${email}`, {
          email,
          email_verified: true,
          firebase: { sign_in_provider: 'google.com' },
        })
        .firestore();
      await assertFails(getDoc(doc(db, sharePath)));
    }
  });

  it('a spoofed email with an embedded @ before the orono domain is denied', async () => {
    await assertFails(getDoc(doc(asSpoofedEmail(), sharePath)));
  });

  it('host can always read their own substitute share', async () => {
    await assertSucceeds(getDoc(doc(asHost(), sharePath)));
  });

  it('admin can read substitute share', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), sharePath)));
  });

  it('an unverified account self-reporting an @orono email is denied', async () => {
    await assertFails(getDoc(doc(asUnverifiedOronoImpersonator(), sharePath)));
  });
});

describe('shared_collections — read, substitute share expiry', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), sharePath),
        subShareDoc({ expiresAt: NOW_MS - 60_000 })
      );
    });
  });

  it('Orono email is denied on expired substitute share', async () => {
    await assertFails(getDoc(doc(asOronoTeacher(), sharePath)));
  });

  it('host can still read their own expired substitute share', async () => {
    await assertSucceeds(getDoc(doc(asHost(), sharePath)));
  });

  it('admin can read expired substitute share', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), sharePath)));
  });
});

describe('shared_collections — a sub share whose first day is ahead', () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), sharePath),
        namedSubShareDoc({
          availableFrom: NOW_MS + DAY_MS,
          availableThrough: NOW_MS + 2 * DAY_MS,
        })
      );
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
      await setDoc(doc(ctx.firestore(), contentPath), contentDoc());
      await setDoc(doc(ctx.firestore(), keyPath), keyDoc());
    });
  });

  it('the named sub cannot read the share, its boards, content or keys yet', async () => {
    const sub = asOronoTeacher();
    await assertFails(getDoc(doc(sub, sharePath)));
    await assertFails(getDoc(doc(sub, boardPath)));
    await assertFails(getDoc(doc(sub, contentPath)));
    await assertFails(getDoc(doc(sub, keyPath)));
  });

  it('the host and an admin still read it', async () => {
    await assertSucceeds(getDoc(doc(asHost(), sharePath)));
    await assertSucceeds(getDoc(doc(asHost(), boardPath)));
    await assertSucceeds(getDoc(doc(asAdmin(), sharePath)));
  });

  it('the sub reads everything once the first day has started', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        availableFrom: NOW_MS - 60_000,
        updatedAt: NOW_MS,
      })
    );
    const sub = asOronoTeacher();
    await assertSucceeds(getDoc(doc(sub, sharePath)));
    await assertSucceeds(getDoc(doc(sub, boardPath)));
    await assertSucceeds(getDoc(doc(sub, contentPath)));
    await assertSucceeds(getDoc(doc(sub, keyPath)));
  });

  it('the host can move the first day later, which closes it again', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), sharePath), {
        availableFrom: NOW_MS - 60_000,
      });
    });
    await assertSucceeds(getDoc(doc(asOronoTeacher(), sharePath)));
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        availableFrom: NOW_MS + DAY_MS,
        availableThrough: NOW_MS + 2 * DAY_MS,
      })
    );
    await assertFails(getDoc(doc(asOronoTeacher(), sharePath)));
  });

  it('the days must be numbers on update', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), { availableFrom: 'tomorrow' })
    );
    await assertFails(
      updateDoc(doc(asHost(), sharePath), { availableThrough: true })
    );
  });

  it('the sub directory query still lists it, so the link can say when it opens', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(asOronoTeacher(), 'shared_collections'),
          where('intendedMode', '==', 'substitute'),
          where(documentId(), '==', SHARE_ID)
        )
      )
    );
  });
});

describe('shared_collections — create, sub share days', () => {
  it('a sub share may be created to open on a later day', async () => {
    await assertSucceeds(
      setDoc(
        doc(asHost(), sharePath),
        subShareDoc({
          availableFrom: NOW_MS + 24 * 60 * 60 * 1000,
          availableThrough: NOW_MS + 2 * 24 * 60 * 60 * 1000,
        })
      )
    );
  });

  it('the days must be numbers on create', async () => {
    await assertFails(
      setDoc(doc(asHost(), sharePath), subShareDoc({ availableFrom: 'soon' }))
    );
    await assertFails(
      setDoc(doc(asHost(), sharePath), subShareDoc({ availableThrough: null }))
    );
  });
});

describe('shared_collections — create, valid copy payload', () => {
  it('host creates a copy share with valid payload', async () => {
    await assertSucceeds(setDoc(doc(asHost(), sharePath), copyShareDoc()));
  });
});

describe('shared_collections — create, boardIds validation', () => {
  it('create rejected when boardIds is empty', async () => {
    await assertFails(
      setDoc(doc(asHost(), sharePath), copyShareDoc({ boardIds: [] }))
    );
  });

  it('create rejected when boardIds exceeds 500 entries', async () => {
    const tooMany = Array.from({ length: 501 }, (_, i) => `board-${i}`);
    await assertFails(
      setDoc(doc(asHost(), sharePath), copyShareDoc({ boardIds: tooMany }))
    );
  });

  it('create allowed at exactly 500 entries', async () => {
    const exactly500 = Array.from({ length: 500 }, (_, i) => `board-${i}`);
    await assertSucceeds(
      setDoc(doc(asHost(), sharePath), copyShareDoc({ boardIds: exactly500 }))
    );
  });
});

describe('shared_collections — create, intendedMode validation', () => {
  it('create rejected when intendedMode is "synced"', async () => {
    await assertFails(
      setDoc(doc(asHost(), sharePath), copyShareDoc({ intendedMode: 'synced' }))
    );
  });

  it('create rejected when intendedMode is "invalid"', async () => {
    await assertFails(
      setDoc(
        doc(asHost(), sharePath),
        copyShareDoc({ intendedMode: 'invalid' })
      )
    );
  });

  it('create accepted with intendedMode "substitute"', async () => {
    await assertSucceeds(setDoc(doc(asHost(), sharePath), subShareDoc()));
  });
});

describe('shared_collections — create, substitute field constraints', () => {
  it('substitute create rejected without expiresAt', async () => {
    const { expiresAt: _expiresAt, ...payload } = subShareDoc();
    await assertFails(setDoc(doc(asHost(), sharePath), payload));
  });

  it('substitute create rejected when expiresAt is in the past', async () => {
    await assertFails(
      setDoc(
        doc(asHost(), sharePath),
        subShareDoc({ expiresAt: NOW_MS - 1000 })
      )
    );
  });

  it('substitute create rejected when expiresAt is more than 14 days out', async () => {
    await assertFails(
      setDoc(
        doc(asHost(), sharePath),
        subShareDoc({ expiresAt: Date.now() + FOURTEEN_DAYS_MS + 10_000 })
      )
    );
  });

  it('substitute create accepted at exactly the 14-day boundary', async () => {
    await assertSucceeds(
      setDoc(
        doc(asHost(), sharePath),
        subShareDoc({ expiresAt: NOW_MS + FOURTEEN_DAYS_MS - 60_000 })
      )
    );
  });

  it('substitute create rejected without buildingId', async () => {
    const { buildingId: _buildingId, ...payload } = subShareDoc();
    await assertFails(setDoc(doc(asHost(), sharePath), payload));
  });

  it('substitute create rejected with empty buildingId', async () => {
    await assertFails(
      setDoc(doc(asHost(), sharePath), subShareDoc({ buildingId: '' }))
    );
  });
});

describe('shared_collections — create, substitute Drive-grant fields', () => {
  const driveGrants = [
    { email: 'sub@orono.k12.mn.us', fileId: 'file-1', permissionId: 'perm-1' },
  ];

  it('substitute create accepted with subEmails + driveGrants', async () => {
    await assertSucceeds(
      setDoc(
        doc(asHost(), sharePath),
        subShareDoc({
          subEmails: ['sub@orono.k12.mn.us'],
          driveGrants,
        })
      )
    );
  });

  it('substitute create takes up to 50 ticked calendars', async () => {
    await assertSucceeds(
      setDoc(doc(asHost(), sharePath), subShareDoc({ calendarIds: [] }))
    );
    await assertFails(
      setDoc(
        doc(asHost(), `shared_collections/${SHARE_ID}-big`),
        subShareDoc({
          calendarIds: Array.from({ length: 51 }, (_, i) => `cal-${i}`),
        })
      )
    );
  });

  it('only the host rewrites driveGrants, which is how a sub is added later', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), sharePath),
        subShareDoc({ subEmails: ['sub@orono.k12.mn.us'], driveGrants })
      );
    });
    const added = [
      ...driveGrants,
      { email: 'ohssub@orono.k12.mn.us', fileId: 'f', permissionId: 'p2' },
    ];
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        subEmails: ['sub@orono.k12.mn.us', 'ohssub@orono.k12.mn.us'],
        driveGrants: added,
        updatedAt: NOW_MS,
      })
    );
    await assertFails(
      updateDoc(doc(asOronoTeacher(), sharePath), { driveGrants: added })
    );
  });
});

describe('shared_collections — create, hostUid impersonation', () => {
  it('create rejected when hostUid does not match auth uid', async () => {
    await assertFails(
      setDoc(
        doc(asExternalTeacher(), sharePath),
        copyShareDoc({ hostUid: HOST_UID })
      )
    );
  });
});

describe('shared_collections — update, substitute manager writes', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
    });
  });

  it('host can re-push the boards, sections and contentVersion', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        boardIds: ['board-1', 'board-2'],
        boards: [
          { id: 'board-1', name: 'Monday', sectionId: 'col-xyz', order: 0 },
          { id: 'board-2', name: 'Tuesday', sectionId: 'col-xyz', order: 1 },
        ],
        sections: [{ id: 'col-xyz', name: 'Sub Collection' }],
        kind: 'collection',
        defaultBoardId: 'board-1',
        contentVersion: 2,
        updatedAt: NOW_MS,
      })
    );
  });

  it('host can extend the expiry inside the 14-day cap', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        expiresAt: NOW_MS + FOURTEEN_DAYS_MS - 60_000,
        updatedAt: NOW_MS,
      })
    );
  });

  it('extend past 14 days is rejected', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        expiresAt: NOW_MS + FOURTEEN_DAYS_MS + 60_000,
      })
    );
  });

  it('host can stamp the expiry in the past to end the share now', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        expiresAt: NOW_MS - 1,
        updatedAt: NOW_MS,
      })
    );
  });

  it('host can stamp the names file on a re-push', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        namesFileId: 'names-file-1',
        contentVersion: 2,
        updatedAt: NOW_MS,
      })
    );
  });

  it('host can record the ticked calendars on a re-push', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        calendarIds: ['cal-1'],
        updatedAt: NOW_MS,
      })
    );
  });

  it('host cannot record more than 50 calendars, or a non-list', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        calendarIds: Array.from({ length: 51 }, (_, i) => `cal-${i}`),
        updatedAt: NOW_MS,
      })
    );
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        calendarIds: 'cal-1',
        updatedAt: NOW_MS,
      })
    );
  });

  it('host can retarget the named subs', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        subEmails: ['ohssub@orono.k12.mn.us'],
        updatedAt: NOW_MS,
      })
    );
  });

  it('more than 20 named subs is rejected', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        subEmails: Array.from(
          { length: 21 },
          (_, i) => `sub${i.toString()}@orono.k12.mn.us`
        ),
      })
    );
  });

  it('buildingId stays pinned', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), { buildingId: 'oms' })
    );
  });

  it('intendedMode stays pinned', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), { intendedMode: 'copy' })
    );
  });

  it('hostUid stays pinned', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), { hostUid: ORONO_UID })
    );
  });

  it('a key outside the allowlist is rejected even alongside allowed ones', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        contentVersion: 2,
        initialState: { widgets: [] },
      })
    );
  });

  it('emptying the board list is rejected', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), { boardIds: [], updatedAt: NOW_MS })
    );
  });

  it('a board list that is not a list is rejected', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        boardIds: 'board-1',
        updatedAt: NOW_MS,
      })
    );
  });

  it('a board list past the 500 cap is rejected', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        boardIds: Array.from(
          { length: 501 },
          (_, i) => `board-${i.toString()}`
        ),
        updatedAt: NOW_MS,
      })
    );
  });

  it('blanking the collection name is rejected', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        collection: { name: '' },
        updatedAt: NOW_MS,
      })
    );
  });

  it('a board tree past the 500 cap is rejected', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        boards: Array.from({ length: 501 }, (_, i) => ({
          id: `board-${i.toString()}`,
          name: 'Board',
          sectionId: 'col-xyz',
          order: i,
        })),
        updatedAt: NOW_MS,
      })
    );
  });

  it('the share cannot be turned back into a copy share', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        intendedMode: 'copy',
        updatedAt: NOW_MS,
      })
    );
  });

  it('a named sub cannot update the share', async () => {
    await assertFails(
      updateDoc(doc(asOronoTeacher(), sharePath), { contentVersion: 99 })
    );
  });

  it('a non-host teacher cannot end the share', async () => {
    await assertFails(
      updateDoc(doc(asExternalTeacher(), sharePath), { expiresAt: NOW_MS - 1 })
    );
  });
});

describe('shared_collections — update, a copy share cannot become a sub share', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), copyShareDoc());
    });
  });

  it('flipping intendedMode to substitute is rejected', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        intendedMode: 'substitute',
        buildingId: 'ohs',
        expiresAt: NOW_MS + FOURTEEN_DAYS_MS * 100,
      })
    );
  });

  it('a copy share still takes an ordinary edit', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        collection: { name: 'Renamed' },
      })
    );
  });

  it('a copy share cannot be reassigned to another host', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), { hostUid: ORONO_UID })
    );
  });

  it('a copy share cannot take more than 20 named subs', async () => {
    await assertFails(
      updateDoc(doc(asHost(), sharePath), {
        subEmails: Array.from(
          { length: 21 },
          (_, i) => `sub${i.toString()}@orono.k12.mn.us`
        ),
      })
    );
  });
});

describe('shared_collections — read after substitute manager writes', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
  });

  it('an Orono sub still reads the share and its boards after an update', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        contentVersion: 2,
        updatedAt: NOW_MS,
      })
    );
    await assertSucceeds(getDoc(doc(asOronoTeacher(), sharePath)));
    await assertSucceeds(getDoc(doc(asOronoTeacher(), boardPath)));
  });

  it('ending the share denies the sub the share doc and its boards', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        expiresAt: NOW_MS - 1,
        updatedAt: NOW_MS,
      })
    );
    await assertFails(getDoc(doc(asOronoTeacher(), sharePath)));
    await assertFails(getDoc(doc(asOronoTeacher(), boardPath)));
  });

  it('the host still reads an ended share, so the sweep can clean it up', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), { expiresAt: NOW_MS - 1 })
    );
    await assertSucceeds(getDoc(doc(asHost(), sharePath)));
    await assertSucceeds(getDoc(doc(asHost(), boardPath)));
  });

  it('an external teacher is still denied after an update', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), { contentVersion: 3 })
    );
    await assertFails(getDoc(doc(asExternalTeacher(), sharePath)));
    await assertFails(getDoc(doc(asExternalTeacher(), boardPath)));
  });
});

describe('shared_collections — update, copy share', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), copyShareDoc());
    });
  });

  it('host can update a copy share', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), sharePath), {
        'collection.name': 'Renamed Collection',
      })
    );
  });

  it('admin cannot rename another host\u2019s copy share', async () => {
    await assertFails(
      updateDoc(doc(asAdmin(), sharePath), {
        'collection.name': 'Admin Renamed',
      })
    );
  });

  it('non-host cannot update a copy share', async () => {
    await assertFails(
      updateDoc(doc(asExternalTeacher(), sharePath), {
        'collection.name': 'Hijacked',
      })
    );
  });
});

describe('shared_collections — delete', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), copyShareDoc());
    });
  });

  it('host can delete their own share', async () => {
    await assertSucceeds(deleteDoc(doc(asHost(), sharePath)));
  });

  it('admin can delete a share', async () => {
    await assertSucceeds(deleteDoc(doc(asAdmin(), sharePath)));
  });

  it('non-host cannot delete a share', async () => {
    await assertFails(deleteDoc(doc(asExternalTeacher(), sharePath)));
  });
});

describe('shared_collections/boards — read', () => {
  it('positive: non-host authed teacher reads board on copy share', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), copyShareDoc());
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertSucceeds(getDoc(doc(asExternalTeacher(), boardPath)));
  });

  it('negative: non-Orono teacher denied reading board on substitute share', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertFails(getDoc(doc(asExternalTeacher(), boardPath)));
  });

  it('positive: Orono email can read board on substitute share', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertSucceeds(getDoc(doc(asOronoTeacher(), boardPath)));
  });

  it('a spoofed email with an embedded @ before the orono domain is denied on the board subcollection', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertFails(getDoc(doc(asSpoofedEmail(), boardPath)));
  });

  it('unauthenticated read of board doc fails', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), copyShareDoc());
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertFails(getDoc(doc(asUnauth(), boardPath)));
  });

  it('Orono teacher denied reading board on expired substitute share', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), sharePath),
        subShareDoc({ expiresAt: NOW_MS - 60_000 })
      );
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertFails(getDoc(doc(asOronoTeacher(), boardPath)));
  });

  it('host can read board on expired substitute share', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), sharePath),
        subShareDoc({ expiresAt: NOW_MS - 60_000 })
      );
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertSucceeds(getDoc(doc(asHost(), boardPath)));
  });

  it('an unverified account self-reporting an @orono email is denied on the board subcollection', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertFails(getDoc(doc(asUnverifiedOronoImpersonator(), boardPath)));
  });
});

describe('shared_collections/boards — write authorization', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), sharePath),
        copyShareDoc({ boardIds: ['board-1', BOARD_ID] })
      );
    });
  });

  it('host cannot write a snapshot for a board the share does not list, but can delete one', async () => {
    const unlisted = `shared_collections/${SHARE_ID}/boards/board-9`;
    await assertFails(
      setDoc(doc(asHost(), unlisted), boardSnapshotDoc('board-9'))
    );
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), unlisted), boardSnapshotDoc('board-9'));
    });
    await assertSucceeds(deleteDoc(doc(asHost(), unlisted)));
  });

  it('host can create a board snapshot', async () => {
    await assertSucceeds(setDoc(doc(asHost(), boardPath), boardSnapshotDoc()));
  });

  it('non-host cannot create a board snapshot', async () => {
    await assertFails(
      setDoc(doc(asExternalTeacher(), boardPath), boardSnapshotDoc())
    );
  });

  it('host can update a board snapshot', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertSucceeds(
      setDoc(doc(asHost(), boardPath), {
        ...boardSnapshotDoc(),
        name: 'Updated',
      })
    );
  });

  it('non-host cannot update a board snapshot', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertFails(
      setDoc(doc(asExternalTeacher(), boardPath), {
        ...boardSnapshotDoc(),
        name: 'Hijacked',
      })
    );
  });

  it('host can delete a board snapshot', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertSucceeds(deleteDoc(doc(asHost(), boardPath)));
  });

  it('non-host cannot delete a board snapshot', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), boardPath), boardSnapshotDoc());
    });
    await assertFails(deleteDoc(doc(asExternalTeacher(), boardPath)));
  });
});

describe('shared_collections — substitute directory list query', () => {
  const dirQuery = (db: ReturnType<typeof asOronoTeacher>) =>
    query(
      collection(db, 'shared_collections'),
      where('intendedMode', '==', 'substitute'),
      where('buildingId', '==', 'ohs'),
      where('expiresAt', '>', Date.now())
    );

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), 'shared_collections/live-col'),
        subShareDoc()
      );
    });
  });

  it('Orono sub can run the /subs Collections directory query', async () => {
    await assertSucceeds(getDocs(dirQuery(asOronoTeacher())));
  });

  it('the query still succeeds when it matches nothing', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), 'shared_collections/live-col'));
    });
    await assertSucceeds(getDocs(dirQuery(asOronoTeacher())));
  });

  it('non-Orono email is denied on the directory query', async () => {
    await assertFails(getDocs(dirQuery(asExternalTeacher())));
  });

  it('an unverified account self-reporting an @orono email is denied the directory query', async () => {
    await assertFails(getDocs(dirQuery(asUnverifiedOronoImpersonator())));
  });

  it('host can list their own substitute Collection shares', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(asHost(), 'shared_collections'),
          where('hostUid', '==', HOST_UID),
          where('intendedMode', '==', 'substitute')
        )
      )
    );
  });

  it('an unscoped list is denied for a non-admin', async () => {
    await assertFails(
      getDocs(query(collection(asOronoTeacher(), 'shared_collections')))
    );
  });
});

describe('shared_collections/content — read', () => {
  it('positive: Orono sub reads bundled content on a live substitute share', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
      await setDoc(doc(ctx.firestore(), contentPath), contentDoc());
    });
    await assertSucceeds(getDoc(doc(asOronoTeacher(), contentPath)));
  });

  it('positive: non-host authed teacher reads content on a copy share', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), copyShareDoc());
      await setDoc(doc(ctx.firestore(), contentPath), contentDoc());
    });
    await assertSucceeds(getDoc(doc(asExternalTeacher(), contentPath)));
  });

  it('negative: non-Orono teacher denied content on a substitute share', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
      await setDoc(doc(ctx.firestore(), contentPath), contentDoc());
    });
    await assertFails(getDoc(doc(asExternalTeacher(), contentPath)));
  });

  it('negative: Orono sub denied content once the share has expired', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), sharePath),
        subShareDoc({ expiresAt: NOW_MS - 60_000 })
      );
      await setDoc(doc(ctx.firestore(), contentPath), contentDoc());
    });
    await assertFails(getDoc(doc(asOronoTeacher(), contentPath)));
  });

  it('negative: an unverified account self-reporting an @orono email is denied content', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
      await setDoc(doc(ctx.firestore(), contentPath), contentDoc());
    });
    await assertFails(
      getDoc(doc(asUnverifiedOronoImpersonator(), contentPath))
    );
  });

  it('negative: unauthenticated read of content fails', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), copyShareDoc());
      await setDoc(doc(ctx.firestore(), contentPath), contentDoc());
    });
    await assertFails(getDoc(doc(asUnauth(), contentPath)));
  });

  it('positive: host reads content on an expired share, for cleanup', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), sharePath),
        subShareDoc({ expiresAt: NOW_MS - 60_000 })
      );
      await setDoc(doc(ctx.firestore(), contentPath), contentDoc());
    });
    await assertSucceeds(getDoc(doc(asHost(), contentPath)));
  });
});

describe('shared_collections/content — write authorization', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
    });
  });

  it('host can write and delete bundled content', async () => {
    await assertSucceeds(setDoc(doc(asHost(), contentPath), contentDoc()));
    await assertSucceeds(deleteDoc(doc(asHost(), contentPath)));
  });

  it('a sub cannot write content', async () => {
    await assertFails(setDoc(doc(asOronoTeacher(), contentPath), contentDoc()));
  });

  it('a sub cannot delete content', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), contentPath), contentDoc());
    });
    await assertFails(deleteDoc(doc(asOronoTeacher(), contentPath)));
  });
});

describe('shared_collections/content — calendar items', () => {
  const calPath = `shared_collections/${SHARE_ID}/content/calendar_w1`;
  const seedCal = async (share: Record<string, unknown>) =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), share);
      await setDoc(doc(ctx.firestore(), calPath), {
        kind: 'calendar',
        itemId: 'w1',
        bundledAt: NOW_MS,
        payload: { events: [] },
      });
    });

  it('a share with no ticked list reads as before, link-only subs included', async () => {
    await seedCal(subShareDoc());
    await assertSucceeds(getDoc(doc(asUnnamedOronoSub(), calPath)));
    await assertSucceeds(getDoc(doc(asHost(), calPath)));
  });

  it('a named sub, the host and an admin read it', async () => {
    await seedCal(namedSubShareDoc({ calendarIds: ['cal-1'] }));
    await assertSucceeds(getDoc(doc(asOronoTeacher(), calPath)));
    await assertSucceeds(getDoc(doc(asHost(), calPath)));
    await assertSucceeds(getDoc(doc(asAdmin(), calPath)));
  });

  it('a district teacher the share does not name is denied', async () => {
    await seedCal(namedSubShareDoc({ calendarIds: ['cal-1'] }));
    await assertFails(getDoc(doc(asUnnamedOronoSub(), calPath)));
    await seedCal(subShareDoc({ calendarIds: [] }));
    await assertFails(getDoc(doc(asUnnamedOronoSub(), calPath)));
  });

  it('a non-calendar item stays readable to every district teacher', async () => {
    const otherPath = `shared_collections/${SHARE_ID}/content/drawing_w1`;
    await seedCal(namedSubShareDoc({ calendarIds: ['cal-1'] }));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), otherPath), { kind: 'drawing' });
    });
    await assertSucceeds(getDoc(doc(asUnnamedOronoSub(), otherPath)));
  });

  it('only the host writes calendar content', async () => {
    await seedCal(namedSubShareDoc({ calendarIds: ['cal-1'] }));
    await assertSucceeds(
      setDoc(doc(asHost(), calPath), { kind: 'calendar', itemId: 'w1' })
    );
    await assertFails(
      setDoc(doc(asOronoTeacher(), calPath), { kind: 'calendar', itemId: 'w1' })
    );
  });

  it('the host lists content, calendar included', async () => {
    await seedCal(namedSubShareDoc({ calendarIds: ['cal-1'] }));
    await assertSucceeds(
      getDocs(collection(asHost(), `shared_collections/${SHARE_ID}/content`))
    );
  });
});

describe('shared_collections/keys — read', () => {
  it('positive: a sub the share names by email can read a key', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), namedSubShareDoc());
      await setDoc(doc(ctx.firestore(), keyPath), keyDoc());
    });
    await assertSucceeds(getDoc(doc(asOronoTeacher(), keyPath)));
  });

  it('negative: a district teacher the share does not name is denied', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), namedSubShareDoc());
      await setDoc(doc(ctx.firestore(), keyPath), keyDoc());
    });
    await assertFails(getDoc(doc(asUnnamedOronoSub(), keyPath)));
  });

  it('negative: a named sub is denied once the share has expired', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), sharePath),
        namedSubShareDoc({ expiresAt: NOW_MS - 60_000 })
      );
      await setDoc(doc(ctx.firestore(), keyPath), keyDoc());
    });
    await assertFails(getDoc(doc(asOronoTeacher(), keyPath)));
  });

  it('negative: an unverified account self-reporting a named @orono email is denied', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), namedSubShareDoc());
      await setDoc(doc(ctx.firestore(), keyPath), keyDoc());
    });
    await assertFails(getDoc(doc(asUnverifiedOronoImpersonator(), keyPath)));
  });

  it('negative: a share naming nobody exposes its keys to nobody but the host', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), subShareDoc());
      await setDoc(doc(ctx.firestore(), keyPath), keyDoc());
    });
    await assertFails(getDoc(doc(asOronoTeacher(), keyPath)));
    await assertSucceeds(getDoc(doc(asHost(), keyPath)));
  });

  it('negative: a copy share does not open its keys to every authed user', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), copyShareDoc());
      await setDoc(doc(ctx.firestore(), keyPath), keyDoc());
    });
    await assertFails(getDoc(doc(asExternalTeacher(), keyPath)));
  });

  it('positive: host and admin can read a key', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), namedSubShareDoc());
      await setDoc(doc(ctx.firestore(), keyPath), keyDoc());
    });
    await assertSucceeds(getDoc(doc(asHost(), keyPath)));
    await assertSucceeds(getDoc(doc(asAdmin(), keyPath)));
  });

  const rosterSupportsPath = `shared_collections/${SHARE_ID}/keys/roster_supports`;
  const seedRosterSupports = () =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), namedSubShareDoc());
      await setDoc(doc(ctx.firestore(), keyPath), keyDoc());
      await setDoc(doc(ctx.firestore(), rosterSupportsPath), {
        students: { 'test:s1@orono.k12.mn.us': { readAloud: true } },
      });
    });

  it('negative: a named sub is refused the roster supports key but still reads other keys', async () => {
    await seedRosterSupports();
    await assertFails(getDoc(doc(asOronoTeacher(), rosterSupportsPath)));
    await assertSucceeds(getDoc(doc(asOronoTeacher(), keyPath)));
  });

  it('positive: host and admin can read the roster supports key', async () => {
    await seedRosterSupports();
    await assertSucceeds(getDoc(doc(asHost(), rosterSupportsPath)));
    await assertSucceeds(getDoc(doc(asAdmin(), rosterSupportsPath)));
  });

  it('positive: the host lists every key, roster supports included', async () => {
    await seedRosterSupports();
    const keysPath = `shared_collections/${SHARE_ID}/keys`;
    await assertSucceeds(getDocs(collection(asHost(), keysPath)));
    await assertSucceeds(
      getDocs(
        query(
          collection(asHost(), keysPath),
          where('kind', '==', 'guidedLearning')
        )
      )
    );
  });

  it('negative: a named sub cannot list the keys collection', async () => {
    await seedRosterSupports();
    await assertFails(
      getDocs(
        collection(asOronoTeacher(), `shared_collections/${SHARE_ID}/keys`)
      )
    );
  });

  it('negative: unauthenticated read of a key fails', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), namedSubShareDoc());
      await setDoc(doc(ctx.firestore(), keyPath), keyDoc());
    });
    await assertFails(getDoc(doc(asUnauth(), keyPath)));
  });
});

describe('shared_collections/keys — write authorization', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), sharePath), namedSubShareDoc());
    });
  });

  it('host can write and delete a key', async () => {
    await assertSucceeds(setDoc(doc(asHost(), keyPath), keyDoc()));
    await assertSucceeds(deleteDoc(doc(asHost(), keyPath)));
  });

  it('a named sub cannot write a key', async () => {
    await assertFails(setDoc(doc(asOronoTeacher(), keyPath), keyDoc()));
  });

  it('a named sub cannot delete a key', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), keyPath), keyDoc());
    });
    await assertFails(deleteDoc(doc(asOronoTeacher(), keyPath)));
  });
});
