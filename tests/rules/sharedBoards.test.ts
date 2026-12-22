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
  setDoc,
  getDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  doc,
  collection,
  query,
  where,
  orderBy,
  getDocs,
} from 'firebase/firestore';
import {
  NOT_STAFF_DISTRICT_EMAILS,
  seedDistrictStaff,
} from './districtStaffSeed';

const PROJECT_ID = 'spartboard-shared-boards';
const SHARE_ID = 'share-rules-test';
const HOST_UID = 'host-uid';
const COLLAB_UID = 'collaborator-uid';
const VIEWER_UID = 'viewer-uid';
const STRANGER_UID = 'stranger-uid';

const ORONO_UID = 'orono-teacher-uid';
const ORONO_EMAIL = 'teacher@orono.k12.mn.us';
const ADMIN_UID = 'admin-uid-sb';
const ADMIN_EMAIL = 'admin@external-district.org';

const NOW_MS = Date.now();
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const HOST_EMAIL = 'host@orono.k12.mn.us';
const asHost = () =>
  testEnv
    .authenticatedContext(HOST_UID, { email: HOST_EMAIL, email_verified: true })
    .firestore();

const COLLAB_EMAIL = 'collab@orono.k12.mn.us';
const asCollab = () =>
  testEnv
    .authenticatedContext(COLLAB_UID, {
      email: COLLAB_EMAIL,
      email_verified: true,
    })
    .firestore();

const asViewer = () =>
  testEnv
    .authenticatedContext(VIEWER_UID, { email: 'viewer@example.com' })
    .firestore();

const asStranger = () =>
  testEnv
    .authenticatedContext(STRANGER_UID, { email: 'stranger@example.com' })
    .firestore();

const STAFF_STRANGER_EMAIL = 'stranger@orono.k12.mn.us';
const asStaffStranger = () =>
  testEnv
    .authenticatedContext(STRANGER_UID, {
      email: STAFF_STRANGER_EMAIL,
      email_verified: true,
    })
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
    .authenticatedContext('unverified-orono-impersonator-uid', {
      email: ORONO_EMAIL,
      email_verified: false,
    })
    .firestore();

const asAdmin = () =>
  testEnv
    .authenticatedContext(ADMIN_UID, {
      email: ADMIN_EMAIL,
      email_verified: true,
    })
    .firestore();

const seededShare = (overrides: Record<string, unknown> = {}) => ({
  name: 'Shared Board',
  background: 'bg-slate-800',
  widgets: [],
  sharedAt: 1000,
  originalAuthor: HOST_UID,
  originalAuthorName: 'Host Display',
  participants: {
    [COLLAB_UID]: { role: 'collaborator', joinedAt: 1000 },
    [VIEWER_UID]: { role: 'viewer', joinedAt: 1000 },
  },
  updatedAt: 1000,
  updatedBy: HOST_UID,
  ...overrides,
});

const subShareDoc = (overrides: Record<string, unknown> = {}) => ({
  name: 'Sub Board',
  background: 'bg-slate-800',
  widgets: [],
  sharedAt: 1000,
  originalAuthor: HOST_UID,
  originalAuthorName: 'Host Display',
  intendedMode: 'substitute',
  buildingId: 'ohs',
  expiresAt: NOW_MS + FOURTEEN_DAYS_MS - 60_000, // 1 minute under the cap
  initialState: [],
  updatedAt: 1000,
  updatedBy: HOST_UID,
  ...overrides,
});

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

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(
      doc(ctx.firestore(), `shared_boards/${SHARE_ID}`),
      seededShare()
    );
    await setDoc(doc(ctx.firestore(), `admins/${ADMIN_EMAIL}`), {
      email: ADMIN_EMAIL,
    });
    await seedDistrictStaff(ctx.firestore(), [
      ORONO_EMAIL,
      HOST_EMAIL,
      COLLAB_EMAIL,
      STAFF_STRANGER_EMAIL,
    ]);
  });
});

describe('shared_boards — read', () => {
  it('any authenticated user can read a known shareId', async () => {
    await assertSucceeds(
      getDoc(doc(asStranger(), `shared_boards/${SHARE_ID}`))
    );
  });
});

describe('shared_boards — read, substitute share', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `shared_boards/${SHARE_ID}`),
        subShareDoc()
      );
    });
  });

  it('non-Orono email is denied on substitute share', async () => {
    await assertFails(getDoc(doc(asStranger(), `shared_boards/${SHARE_ID}`)));
  });

  it('Orono email is allowed on substitute share', async () => {
    await assertSucceeds(
      getDoc(doc(asOronoTeacher(), `shared_boards/${SHARE_ID}`))
    );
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
      await assertFails(getDoc(doc(db, `shared_boards/${SHARE_ID}`)));
    }
  });

  it('a spoofed email with an embedded @ before the orono domain is denied', async () => {
    const spoofedDb = testEnv
      .authenticatedContext('spoofed-uid', {
        email: 'x@evil.com@orono.k12.mn.us',
      })
      .firestore();
    await assertFails(getDoc(doc(spoofedDb, `shared_boards/${SHARE_ID}`)));
  });

  it('host can always read their own substitute share', async () => {
    await assertSucceeds(getDoc(doc(asHost(), `shared_boards/${SHARE_ID}`)));
  });

  it('admin can read substitute share', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), `shared_boards/${SHARE_ID}`)));
  });

  it('an unverified account self-reporting an @orono email is denied', async () => {
    await assertFails(
      getDoc(doc(asUnverifiedOronoImpersonator(), `shared_boards/${SHARE_ID}`))
    );
  });
});

describe('shared_boards — read, substitute share expiry', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `shared_boards/${SHARE_ID}`),
        subShareDoc({ expiresAt: NOW_MS - 60_000 })
      );
    });
  });

  it('Orono email is denied on expired substitute share', async () => {
    await assertFails(
      getDoc(doc(asOronoTeacher(), `shared_boards/${SHARE_ID}`))
    );
  });

  it('host can still read their own expired substitute share', async () => {
    await assertSucceeds(getDoc(doc(asHost(), `shared_boards/${SHARE_ID}`)));
  });

  it('admin can read expired substitute share', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), `shared_boards/${SHARE_ID}`)));
  });
});

describe('shared_boards — host update', () => {
  it('host can update content fields', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        name: 'Renamed by host',
        widgets: [{ id: 'w1' }],
        updatedAt: 2000,
        updatedBy: HOST_UID,
      })
    );
  });

  it('host can remove a participant', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        [`participants.${VIEWER_UID}`]: deleteField(),
      })
    );
  });

  it('host CANNOT add a participant', async () => {
    await assertFails(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        [`participants.${STRANGER_UID}`]: { role: 'viewer', joinedAt: 2000 },
      })
    );
    await assertFails(
      updateDoc(doc(asAdmin(), `shared_boards/${SHARE_ID}`), {
        participants: { [STRANGER_UID]: { role: 'viewer', joinedAt: 2000 } },
      })
    );
  });

  it('host can rewrite the participants map (kick/promote)', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        [`participants.${COLLAB_UID}`]: {
          role: 'viewer',
          joinedAt: 1500,
        },
        updatedAt: 2000,
        updatedBy: HOST_UID,
      })
    );
  });

  it('host can delete the shared doc (revoke)', async () => {
    await assertSucceeds(deleteDoc(doc(asHost(), `shared_boards/${SHARE_ID}`)));
  });

  it('non-host cannot delete the shared doc', async () => {
    await assertFails(deleteDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`)));
  });

  it('host CANNOT hand the share to another uid via originalAuthor', async () => {
    await assertFails(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        originalAuthor: STRANGER_UID,
      })
    );
  });

  it('admin CANNOT change originalAuthor either', async () => {
    await assertFails(
      updateDoc(doc(asAdmin(), `shared_boards/${SHARE_ID}`), {
        originalAuthor: STRANGER_UID,
      })
    );
  });
});

describe('shared_boards — collaborator update', () => {
  it('collaborator can update content (Synced bidirectional)', async () => {
    await assertSucceeds(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        name: 'Renamed by collab',
        widgets: [{ id: 'w1' }],
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });

  it('collaborator CANNOT change originalAuthor (host uid spoof)', async () => {
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        originalAuthor: COLLAB_UID,
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });

  it('collaborator CANNOT change originalAuthorName (host display-name spoof)', async () => {
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        originalAuthorName: 'Imposter',
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });

  it('collaborator CANNOT mutate the participants map', async () => {
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        [`participants.${STRANGER_UID}`]: {
          role: 'collaborator',
          joinedAt: 9999,
        },
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });

  it('collaborator CANNOT change sharedAt', async () => {
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        sharedAt: 9999,
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });

  it('collaborator CANNOT set or change createdNonce', async () => {
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        createdNonce: 'forged',
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });
});

describe('shared_boards — removed members list', () => {
  const REMOVED_UID = 'removed-teacher-uid';

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `shared_boards/${SHARE_ID}`),
        seededShare({ removed: { [REMOVED_UID]: 1500 } })
      );
    });
  });

  it('host can remove a member and record them as removed in one update', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        [`participants.${VIEWER_UID}`]: deleteField(),
        [`removed.${VIEWER_UID}`]: 2000,
      })
    );
  });

  it('host can clear a removed entry', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        [`removed.${REMOVED_UID}`]: deleteField(),
      })
    );
  });

  it('host CANNOT store more than 200 removed entries', async () => {
    const full = Object.fromEntries(
      Array.from({ length: 200 }, (_, i) => [`uid-${i}`, 1])
    );
    await assertSucceeds(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), { removed: full })
    );
    await assertFails(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        removed: { ...full, 'uid-200': 1 },
      })
    );
  });

  it('host CANNOT store removed as a non-map', async () => {
    await assertFails(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        removed: ['uid-1'],
      })
    );
  });

  it('collaborator CANNOT clear a removed entry to let them rejoin', async () => {
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        [`removed.${REMOVED_UID}`]: deleteField(),
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });

  it('collaborator CANNOT add a uid to removed to block another teacher', async () => {
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        [`removed.${STRANGER_UID}`]: 2000,
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });

  it('collaborator can still update content while removed entries exist', async () => {
    await assertSucceeds(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        name: 'Renamed by collab',
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });
});

describe('shared_boards — viewer (read-only)', () => {
  it('viewer CANNOT update content', async () => {
    await assertFails(
      updateDoc(doc(asViewer(), `shared_boards/${SHARE_ID}`), {
        name: 'Hijacked by viewer',
        updatedAt: 2000,
        updatedBy: VIEWER_UID,
      })
    );
  });
});

describe("shared_boards — the host's board id", () => {
  const shareRef = (db: ReturnType<typeof asHost>) =>
    doc(db, `shared_boards/${SHARE_ID}`);
  const seedHostBoardId = () =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `shared_boards/${SHARE_ID}`), {
        hostDashboardId: 'host-board',
      });
    });

  it('host can create a share with it', async () => {
    await assertSucceeds(
      setDoc(
        doc(asHost(), 'shared_boards/new-with-host-board'),
        seededShare({
          participants: {},
          intendedMode: 'synced',
          hostDashboardId: 'host-board',
        })
      )
    );
  });

  it('host can set it on a mirror write to an older share', async () => {
    await assertSucceeds(
      updateDoc(shareRef(asHost()), {
        hostDashboardId: 'host-board',
        updatedAt: 2000,
        updatedBy: HOST_UID,
      })
    );
  });

  it('a collaborator mirror write keeps it', async () => {
    await seedHostBoardId();
    await assertSucceeds(
      updateDoc(shareRef(asCollab()), {
        name: 'Edited by collaborator',
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
    await assertSucceeds(
      updateDoc(shareRef(asCollab()), {
        hostDashboardId: 'host-board',
        updatedAt: 2001,
        updatedBy: COLLAB_UID,
      })
    );
  });

  it('collaborator CANNOT set it on a share that has none', async () => {
    await assertFails(
      updateDoc(shareRef(asCollab()), {
        hostDashboardId: 'collab-board',
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });

  it('collaborator CANNOT change or clear it', async () => {
    await seedHostBoardId();
    await assertFails(
      updateDoc(shareRef(asCollab()), {
        hostDashboardId: 'collab-board',
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
    await assertFails(
      updateDoc(shareRef(asCollab()), {
        hostDashboardId: deleteField(),
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });

  it('viewer CANNOT write it', async () => {
    await assertFails(
      updateDoc(shareRef(asViewer()), {
        hostDashboardId: 'viewer-board',
        updatedAt: 2000,
        updatedBy: VIEWER_UID,
      })
    );
    await seedHostBoardId();
    await assertFails(
      updateDoc(shareRef(asViewer()), {
        hostDashboardId: 'host-board',
        updatedAt: 2000,
        updatedBy: VIEWER_UID,
      })
    );
  });
});

describe('shared_boards — client self-join is denied (shareMembershipV1 joins)', () => {
  it('no client can add itself to participants, in any mode or role', async () => {
    for (const mode of ['synced', 'view-only', 'copy']) {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await updateDoc(doc(ctx.firestore(), `shared_boards/${SHARE_ID}`), {
          intendedMode: mode,
        });
      });
      for (const role of ['collaborator', 'viewer']) {
        await assertFails(
          updateDoc(doc(asStaffStranger(), `shared_boards/${SHARE_ID}`), {
            [`participants.${STRANGER_UID}`]: { role, joinedAt: 2000 },
          })
        );
      }
    }
  });
});

describe('shared_boards — client self-leave is denied (shareMembershipV1 leaves)', () => {
  it('collaborator CANNOT remove their own participants entry', async () => {
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        [`participants.${COLLAB_UID}`]: deleteField(),
      })
    );
  });

  it('viewer CANNOT remove their own participants entry', async () => {
    await assertFails(
      updateDoc(doc(asViewer(), `shared_boards/${SHARE_ID}`), {
        [`participants.${VIEWER_UID}`]: deleteField(),
      })
    );
  });

  it('participant CANNOT remove ANOTHER user during self-leave', async () => {
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        [`participants.${COLLAB_UID}`]: deleteField(),
        [`participants.${VIEWER_UID}`]: deleteField(),
      })
    );
  });

  it('participant CANNOT change other fields during self-leave', async () => {
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        [`participants.${COLLAB_UID}`]: deleteField(),
        name: 'Hijacked while leaving',
      })
    );
  });
});

describe('shared_boards — intendedMode immutability', () => {
  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `shared_boards/${SHARE_ID}`),
        seededShare({ intendedMode: 'view-only' })
      );
      await setDoc(doc(ctx.firestore(), `admins/${ADMIN_EMAIL}`), {
        email: ADMIN_EMAIL,
      });
      await seedDistrictStaff(ctx.firestore(), [ORONO_EMAIL, HOST_EMAIL]);
    });
  });

  it('host CANNOT mutate intendedMode after create', async () => {
    await assertFails(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        intendedMode: 'synced',
        updatedAt: 2000,
        updatedBy: HOST_UID,
      })
    );
  });

  it('collaborator CANNOT mutate intendedMode', async () => {
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        intendedMode: 'synced',
        updatedAt: 2000,
        updatedBy: COLLAB_UID,
      })
    );
  });

  it('host can still update content while intendedMode stays the same', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        name: 'Renamed but mode preserved',
        intendedMode: 'view-only',
        updatedAt: 2000,
        updatedBy: HOST_UID,
      })
    );
  });
});

describe('shared_boards — substitute directory list query', () => {
  const dirQuery = (db: ReturnType<typeof asOronoTeacher>) =>
    query(
      collection(db, 'shared_boards'),
      where('intendedMode', '==', 'substitute'),
      where('buildingId', '==', 'ohs'),
      where('expiresAt', '>', Date.now())
    );

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), 'shared_boards/live-sub'),
        subShareDoc()
      );
      await setDoc(
        doc(ctx.firestore(), 'shared_boards/expired-sub'),
        subShareDoc({ expiresAt: NOW_MS - 60_000 })
      );
    });
  });

  it('Orono sub can run the /subs directory query', async () => {
    await assertSucceeds(getDocs(dirQuery(asOronoTeacher())));
  });

  it('the query still succeeds when it matches nothing', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), 'shared_boards/live-sub'));
    });
    await assertSucceeds(getDocs(dirQuery(asOronoTeacher())));
  });

  it('non-Orono email is denied on the directory query', async () => {
    await assertFails(getDocs(dirQuery(asStranger())));
  });

  it('a spoofed embedded-@ email is denied on the directory query', async () => {
    const spoofedDb = testEnv
      .authenticatedContext('spoofed-uid', {
        email: 'x@evil.com@orono.k12.mn.us',
      })
      .firestore();
    await assertFails(getDocs(dirQuery(spoofedDb)));
  });

  it('host can list their own substitute shares (cleanup sweep)', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(asHost(), 'shared_boards'),
          where('originalAuthor', '==', HOST_UID),
          where('intendedMode', '==', 'substitute')
        )
      )
    );
  });

  it('an unscoped list is denied for a non-admin', async () => {
    await assertFails(
      getDocs(query(collection(asOronoTeacher(), 'shared_boards')))
    );
  });

  it('an unverified account self-reporting an @orono email is denied the directory query', async () => {
    await assertFails(getDocs(dirQuery(asUnverifiedOronoImpersonator())));
  });
});

describe('shared_boards — PLC board list query', () => {
  const PLC_ID = 'plc-list-test';
  const MEMBER_UID = 'plc-member-uid';

  const plcQuery = (db: ReturnType<typeof asOronoTeacher>) =>
    query(
      collection(db, 'shared_boards'),
      where('plcId', '==', PLC_ID),
      orderBy('updatedAt', 'desc')
    );

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        memberUids: [MEMBER_UID],
      });
      await setDoc(
        doc(ctx.firestore(), 'shared_boards/plc-board'),
        seededShare({ plcId: PLC_ID })
      );
    });
  });

  it("a PLC member can list that PLC's shared boards", async () => {
    const memberDb = testEnv
      .authenticatedContext(MEMBER_UID, { email: 'member@orono.k12.mn.us' })
      .firestore();
    await assertSucceeds(getDocs(plcQuery(memberDb)));
  });

  it('a non-member is denied', async () => {
    await assertFails(getDocs(plcQuery(asStranger())));
  });
});

describe('shared_boards — substitute shares can never acquire a plcId', () => {
  const PLC_ID = 'plc-attach-test';

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
        memberUids: [HOST_UID, ADMIN_UID],
      });
      await setDoc(
        doc(ctx.firestore(), `shared_boards/${SHARE_ID}`),
        subShareDoc()
      );
    });
  });

  it('host cannot attach a plcId to their own substitute share', async () => {
    await assertFails(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), { plcId: PLC_ID })
    );
  });

  it('admin cannot attach a plcId to a substitute share either', async () => {
    await assertFails(
      updateDoc(doc(asAdmin(), `shared_boards/${SHARE_ID}`), { plcId: PLC_ID })
    );
  });

  it('host cannot attach a plcId alongside an otherwise-legal content edit', async () => {
    await assertFails(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        name: 'Renamed',
        plcId: PLC_ID,
      })
    );
  });

  it('host cannot rewrite sharedRosters on a substitute share', async () => {
    await assertFails(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        sharedRosters: [{ id: 'r2', name: 'Other', driveFileId: 'file-2' }],
      })
    );
  });

  it('host CANNOT reassign a substitute share to another uid', async () => {
    await assertFails(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        originalAuthor: STRANGER_UID,
      })
    );
  });

  it('host cannot add or rewrite namesFileId on a substitute share', async () => {
    await assertFails(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        namesFileId: 'victim-roster-file',
      })
    );
  });

  it('a collaborator cannot rewrite originalAuthor on a substitute share', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `shared_boards/${SHARE_ID}`),
        subShareDoc({
          participants: { [COLLAB_UID]: { role: 'collaborator', joinedAt: 1 } },
        })
      );
    });
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        originalAuthor: STRANGER_UID,
      })
    );
  });

  it('a collaborator cannot rewrite driveGrants on a substitute share', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `shared_boards/${SHARE_ID}`),
        subShareDoc({
          participants: { [COLLAB_UID]: { role: 'collaborator', joinedAt: 1 } },
        })
      );
    });
    await assertFails(
      updateDoc(doc(asCollab(), `shared_boards/${SHARE_ID}`), {
        driveGrants: [{ fileId: 'victim-file', permissionId: 'perm-1' }],
      })
    );
  });

  it('admin can still update lifecycle fields on a substitute share', async () => {
    await assertSucceeds(
      updateDoc(doc(asAdmin(), `shared_boards/${SHARE_ID}`), {
        driveGrants: [],
      })
    );
  });

  it('host can still edit content on a substitute share', async () => {
    await assertSucceeds(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), {
        name: 'Renamed',
        widgets: [{ id: 'w1' }],
      })
    );
  });

  it('a non-substitute share can still be tagged into a PLC the host belongs to', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `shared_boards/${SHARE_ID}`),
        seededShare()
      );
    });
    await assertSucceeds(
      updateDoc(doc(asHost(), `shared_boards/${SHARE_ID}`), { plcId: PLC_ID })
    );
  });
});

describe('shared_boards — only staff host a share', () => {
  const NONSTAFF_UID = 'nonstaff-host-uid';
  const NEW_ID = 'share-new';
  const nonStaffContexts = () => [
    testEnv
      .authenticatedContext(NONSTAFF_UID, {
        firebase: { sign_in_provider: 'anonymous' },
      })
      .firestore(),
    testEnv
      .authenticatedContext(NONSTAFF_UID, {
        studentRole: true,
        firebase: { sign_in_provider: 'custom' },
      })
      .firestore(),
    testEnv
      .authenticatedContext(NONSTAFF_UID, {
        email: 'pin-student@example.com',
        pinLogin: true,
        firebase: { sign_in_provider: 'custom' },
      })
      .firestore(),
    testEnv
      .authenticatedContext(NONSTAFF_UID, {
        email: 'someone@gmail.com',
        email_verified: true,
      })
      .firestore(),
    ...NOT_STAFF_DISTRICT_EMAILS.map((email) =>
      testEnv
        .authenticatedContext(NONSTAFF_UID, { email, email_verified: true })
        .firestore()
    ),
  ];

  it('a non-staff account cannot create a synced, view-only or copy share', async () => {
    for (const db of nonStaffContexts()) {
      for (const intendedMode of ['synced', 'view-only', 'copy']) {
        await assertFails(
          setDoc(
            doc(db, `shared_boards/${NEW_ID}`),
            seededShare({
              originalAuthor: NONSTAFF_UID,
              originalAuthorName: 'Mrs. Smith',
              participants: {},
              intendedMode,
            })
          )
        );
      }
    }
  });

  it('a share cannot be created with members, even re-created at a deleted id', async () => {
    await assertFails(
      setDoc(doc(asHost(), `shared_boards/${NEW_ID}`), seededShare())
    );
    await assertSucceeds(deleteDoc(doc(asHost(), `shared_boards/${SHARE_ID}`)));
    await assertFails(
      setDoc(
        doc(asHost(), `shared_boards/${SHARE_ID}`),
        seededShare({
          participants: {
            [STRANGER_UID]: { role: 'collaborator', joinedAt: 2000 },
          },
        })
      )
    );
    await assertSucceeds(
      setDoc(
        doc(asHost(), `shared_boards/${SHARE_ID}`),
        seededShare({ participants: {} })
      )
    );
  });

  it('staff and admins still create shares in every mode', async () => {
    for (const intendedMode of ['synced', 'view-only', 'copy']) {
      await assertSucceeds(
        setDoc(
          doc(asHost(), `shared_boards/${NEW_ID}-${intendedMode}`),
          seededShare({ participants: {}, intendedMode })
        )
      );
      await assertSucceeds(
        setDoc(
          doc(asAdmin(), `shared_boards/admin-${intendedMode}`),
          seededShare({
            originalAuthor: ADMIN_UID,
            participants: {},
            intendedMode,
          })
        )
      );
    }
  });

  it('a non-staff host of an existing share cannot update it', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `shared_boards/${NEW_ID}`),
        seededShare({ originalAuthor: NONSTAFF_UID, intendedMode: 'synced' })
      );
    });
    for (const db of nonStaffContexts()) {
      await assertFails(
        updateDoc(doc(db, `shared_boards/${NEW_ID}`), { name: 'Hijacked' })
      );
    }
  });
});

describe('shared_boards — a synced building admin', () => {
  const BA_UID = 'building-admin-uid';
  const BA_EMAIL = 'principal@orono.k12.mn.us';
  const asBuildingAdmin = () =>
    testEnv
      .authenticatedContext(BA_UID, { email: BA_EMAIL, email_verified: true })
      .firestore();

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `admins/${BA_EMAIL}`), {
        source: 'organizationMembersSync',
        orgId: 'orono',
        roleId: 'building_admin',
      });
      await setDoc(doc(db, `organizations/orono/members/${BA_EMAIL}`), {
        email: BA_EMAIL,
        orgId: 'orono',
        roleId: 'building_admin',
        status: 'active',
      });
    });
  });

  it("cannot list every teacher's shares", async () => {
    await assertFails(getDocs(collection(asBuildingAdmin(), 'shared_boards')));
  });

  it("cannot write itself into another teacher's participants", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), 'shared_boards/view-share'),
        seededShare({ intendedMode: 'view-only' })
      );
    });
    await assertFails(
      updateDoc(doc(asBuildingAdmin(), 'shared_boards/view-share'), {
        [`participants.${BA_UID}`]: { role: 'collaborator', joinedAt: 1 },
      })
    );
    await assertFails(
      updateDoc(doc(asBuildingAdmin(), `shared_boards/${SHARE_ID}`), {
        [`participants.${BA_UID}`]: { role: 'collaborator', joinedAt: 1 },
        name: 'Mine now',
      })
    );
  });

  it('cannot re-role an existing participant', async () => {
    await assertFails(
      updateDoc(doc(asBuildingAdmin(), `shared_boards/${SHARE_ID}`), {
        [`participants.${VIEWER_UID}.role`]: 'collaborator',
      })
    );
  });

  it('still hosts and edits its own share', async () => {
    await assertSucceeds(
      setDoc(
        doc(asBuildingAdmin(), 'shared_boards/ba-own'),
        seededShare({ originalAuthor: BA_UID, participants: {} })
      )
    );
    await assertSucceeds(
      updateDoc(doc(asBuildingAdmin(), 'shared_boards/ba-own'), { name: 'X' })
    );
  });

  it('a hand-made admin keeps unscoped list and cleanup update', async () => {
    await assertSucceeds(getDocs(collection(asAdmin(), 'shared_boards')));
    await assertSucceeds(
      updateDoc(doc(asAdmin(), `shared_boards/${SHARE_ID}`), {
        name: 'Cleaned',
      })
    );
  });
});
