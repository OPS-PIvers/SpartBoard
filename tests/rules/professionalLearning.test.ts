import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
  type TokenOptions,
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
} from 'firebase/firestore';
import { STUDENT_GOOGLE_EMAIL, seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-professional-learning-rules-test';
const ADMIN_EMAIL = 'admin@orono.k12.mn.us';
const BUILDING_ADMIN_EMAIL = 'principal@orono.k12.mn.us';
const AUTHOR_EMAIL = 'author@orono.k12.mn.us';
const TEACHER_EMAIL = 'teacher@orono.k12.mn.us';
const MANAGER_EMAIL = 'manager@orono.k12.mn.us';
const OTHER_EMAIL = 'other@orono.k12.mn.us';
const MODULES = 'pl_modules';
const ROLES = 'pl_roles';
const CONFIG = 'pl_config/settings';

const FIRESTORE_RULES = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const hostPort = (envValue: string | undefined, fallbackPort: number) => {
  const [host, port] = envValue ? envValue.split(':') : [];
  return {
    host: host || '127.0.0.1',
    port: port ? Number(port) : fallbackPort,
  };
};

const google = (email: string): TokenOptions => ({
  email,
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' },
});

const moduleDoc = (ownerEmail: string) => ({
  ownerEmail,
  title: 'Mandated reporter',
  parts: [],
  status: 'draft',
});

const as = (email: string) =>
  testEnv.authenticatedContext(`${email}-uid`, google(email)).firestore();

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(FIRESTORE_RULES, 'utf8'),
      ...hostPort(process.env.FIRESTORE_EMULATOR_HOST, 8080),
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), { addedAt: 1 });
    await setDoc(doc(db, `admins/${BUILDING_ADMIN_EMAIL}`), {
      source: 'organizationMembersSync',
      orgId: 'orono',
      roleId: 'building_admin',
    });
    await seedDistrictStaff(db, [
      TEACHER_EMAIL,
      AUTHOR_EMAIL,
      MANAGER_EMAIL,
      OTHER_EMAIL,
    ]);
    await setDoc(doc(db, `${ROLES}/${MANAGER_EMAIL}`), {
      role: 'manager',
      addedBy: ADMIN_EMAIL,
      addedAt: 1,
    });
    await setDoc(doc(db, `${MODULES}/by-author`), moduleDoc(AUTHOR_EMAIL));
    await setDoc(doc(db, `${MODULES}/by-manager`), moduleDoc(MANAGER_EMAIL));
    await setDoc(doc(db, `${ROLES}/${AUTHOR_EMAIL}`), {
      role: 'author',
      addedBy: ADMIN_EMAIL,
      addedAt: 1,
    });
    await setDoc(doc(db, CONFIG), {
      positions: [{ id: 'para', name: 'Para' }],
    });
  });
});

describe('pl_roles', () => {
  it('lets a person read only their own role', async () => {
    await assertSucceeds(getDoc(doc(as(AUTHOR_EMAIL), ROLES, AUTHOR_EMAIL)));
    await assertSucceeds(getDoc(doc(as(TEACHER_EMAIL), ROLES, TEACHER_EMAIL)));
    await assertFails(getDoc(doc(as(TEACHER_EMAIL), ROLES, AUTHOR_EMAIL)));
    await assertFails(getDocs(collection(as(AUTHOR_EMAIL), ROLES)));
  });

  it('lets site admins list and change the list', async () => {
    const db = as(ADMIN_EMAIL);
    await assertSucceeds(getDocs(collection(db, ROLES)));
    await assertSucceeds(
      setDoc(doc(db, ROLES, TEACHER_EMAIL), {
        role: 'manager',
        addedBy: ADMIN_EMAIL,
        addedAt: 2,
      })
    );
    await assertSucceeds(deleteDoc(doc(db, ROLES, AUTHOR_EMAIL)));
  });

  it('stops anyone else changing the list', async () => {
    for (const email of [BUILDING_ADMIN_EMAIL, AUTHOR_EMAIL, TEACHER_EMAIL]) {
      await assertFails(
        setDoc(doc(as(email), ROLES, email), {
          role: 'manager',
          addedBy: email,
          addedAt: 2,
        })
      );
    }
  });
});

describe('pl_config', () => {
  it('lets district staff and admins read the positions', async () => {
    await assertSucceeds(getDoc(doc(as(TEACHER_EMAIL), CONFIG)));
    await assertSucceeds(getDoc(doc(as(ADMIN_EMAIL), CONFIG)));
  });

  it('keeps students and outsiders out', async () => {
    await assertFails(getDoc(doc(as(STUDENT_GOOGLE_EMAIL), CONFIG)));
    await assertFails(getDoc(doc(as('teacher@example.com'), CONFIG)));
    await assertFails(
      getDoc(doc(testEnv.unauthenticatedContext().firestore(), CONFIG))
    );
  });

  it('lets only site admins change the positions', async () => {
    const next = { positions: [{ id: 'teacher', name: 'Teacher' }] };
    await assertSucceeds(setDoc(doc(as(ADMIN_EMAIL), CONFIG), next));
    await assertFails(setDoc(doc(as(BUILDING_ADMIN_EMAIL), CONFIG), next));
    await assertFails(setDoc(doc(as(AUTHOR_EMAIL), CONFIG), next));
  });
});

describe('pl_modules', () => {
  it('lets an Author create, read, edit and delete only their own', async () => {
    const db = as(AUTHOR_EMAIL);
    await assertSucceeds(
      setDoc(doc(db, MODULES, 'new'), moduleDoc(AUTHOR_EMAIL))
    );
    await assertSucceeds(getDoc(doc(db, MODULES, 'by-author')));
    await assertSucceeds(
      getDocs(
        query(collection(db, MODULES), where('ownerEmail', '==', AUTHOR_EMAIL))
      )
    );
    await assertSucceeds(
      updateDoc(doc(db, MODULES, 'by-author'), { title: 'Data privacy' })
    );
    await assertSucceeds(deleteDoc(doc(db, MODULES, 'by-author')));

    await assertFails(
      setDoc(doc(db, MODULES, 'posing'), moduleDoc(MANAGER_EMAIL))
    );
    await assertFails(getDoc(doc(db, MODULES, 'by-manager')));
    await assertFails(getDocs(collection(db, MODULES)));
    await assertFails(
      updateDoc(doc(db, MODULES, 'by-manager'), { title: 'Mine' })
    );
    await assertFails(deleteDoc(doc(db, MODULES, 'by-manager')));
  });

  it('stops an Author handing a module to someone else', async () => {
    await assertFails(
      updateDoc(doc(as(AUTHOR_EMAIL), MODULES, 'by-author'), {
        ownerEmail: MANAGER_EMAIL,
      })
    );
  });

  it('lets a Manager and a site admin reach every module', async () => {
    for (const email of [MANAGER_EMAIL, ADMIN_EMAIL]) {
      const db = as(email);
      await assertSucceeds(getDocs(collection(db, MODULES)));
      await assertSucceeds(
        updateDoc(doc(db, MODULES, 'by-author'), { title: email })
      );
    }
    await assertSucceeds(
      deleteDoc(doc(as(MANAGER_EMAIL), MODULES, 'by-author'))
    );
  });

  it('keeps teachers, building admins and students out', async () => {
    for (const email of [
      TEACHER_EMAIL,
      BUILDING_ADMIN_EMAIL,
      STUDENT_GOOGLE_EMAIL,
    ]) {
      const db = as(email);
      await assertFails(getDoc(doc(db, MODULES, 'by-author')));
      await assertFails(setDoc(doc(db, MODULES, 'mine'), moduleDoc(email)));
    }
  });

  it('stops a View as tab writing as an Author', async () => {
    const db = testEnv
      .authenticatedContext(`${AUTHOR_EMAIL}-uid`, {
        ...google(AUTHOR_EMAIL),
        viewAs: {
          by: ADMIN_EMAIL,
          sid: 's1',
          ro: false,
          exp: Date.now() + 60_000,
        },
      })
      .firestore();
    await assertFails(
      setDoc(doc(db, MODULES, 'view-as'), moduleDoc(AUTHOR_EMAIL))
    );
  });
});

describe('combined read and write rules still deny', () => {
  it('stops a district teacher editing or deleting a published module they can read', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), MODULES, 'live'), {
        ...moduleDoc(AUTHOR_EMAIL),
        status: 'published',
      });
    });
    const teacher = as(TEACHER_EMAIL);
    await assertSucceeds(getDoc(doc(teacher, MODULES, 'live')));
    await assertFails(
      updateDoc(doc(teacher, MODULES, 'live'), { title: 'Mine' })
    );
    await assertFails(deleteDoc(doc(teacher, MODULES, 'live')));
  });

  it('stops a teacher deleting an assignment that names them', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'pl_assignments/mine'), {
        moduleId: 'by-author',
        ownerEmail: AUTHOR_EMAIL,
        positionIds: [],
        buildingIds: [],
        emails: [TEACHER_EMAIL],
        dueAt: null,
        createdAt: 1,
      });
    });
    const teacher = as(TEACHER_EMAIL);
    await assertSucceeds(getDoc(doc(teacher, 'pl_assignments/mine')));
    await assertFails(deleteDoc(doc(teacher, 'pl_assignments/mine')));
  });

  it("stops an Author editing another owner's module with the owner unchanged", async () => {
    await assertFails(
      updateDoc(doc(as(AUTHOR_EMAIL), MODULES, 'by-manager'), {
        title: 'Taken',
        ownerEmail: MANAGER_EMAIL,
      })
    );
  });
});

describe('pl_path_curation', () => {
  it('is server-only: no client, Manager or admin reads or writes it', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'pl_path_curation/p1'), {
        moduleIds: ['by-author'],
      });
    });
    for (const email of [AUTHOR_EMAIL, MANAGER_EMAIL, ADMIN_EMAIL]) {
      const db = as(email);
      await assertFails(getDoc(doc(db, 'pl_path_curation/p1')));
      await assertFails(
        setDoc(doc(db, 'pl_path_curation/p2'), { moduleIds: ['by-manager'] })
      );
    }
  });
});

describe('published modules', () => {
  it('lets district staff read and list only published modules', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), MODULES, 'live'), {
        ...moduleDoc(AUTHOR_EMAIL),
        status: 'published',
      });
    });
    const db = as(TEACHER_EMAIL);
    await assertSucceeds(getDoc(doc(db, MODULES, 'live')));
    await assertSucceeds(
      getDocs(
        query(collection(db, MODULES), where('status', '==', 'published'))
      )
    );
    await assertFails(getDoc(doc(db, MODULES, 'by-author')));
    await assertFails(getDoc(doc(as(STUDENT_GOOGLE_EMAIL), MODULES, 'live')));
  });
});

describe('pl_assignments', () => {
  const ASSIGNMENTS = 'pl_assignments';
  const assignment = (moduleId: string, ownerEmail: string) => ({
    moduleId,
    ownerEmail,
    positionIds: ['para'],
    buildingIds: [],
    emails: [],
    dueAt: null,
    createdAt: 1,
  });

  it('lets a module editor assign and remove it', async () => {
    const author = as(AUTHOR_EMAIL);
    await assertSucceeds(
      setDoc(
        doc(author, ASSIGNMENTS, 'a1'),
        assignment('by-author', AUTHOR_EMAIL)
      )
    );
    await assertSucceeds(deleteDoc(doc(author, ASSIGNMENTS, 'a1')));
    await assertSucceeds(
      setDoc(
        doc(as(MANAGER_EMAIL), ASSIGNMENTS, 'a2'),
        assignment('by-author', AUTHOR_EMAIL)
      )
    );
  });

  it("stops an Author assigning someone else's module", async () => {
    const author = as(AUTHOR_EMAIL);
    await assertFails(
      setDoc(
        doc(author, ASSIGNMENTS, 'a3'),
        assignment('by-manager', AUTHOR_EMAIL)
      )
    );
    await assertFails(
      setDoc(
        doc(author, ASSIGNMENTS, 'a4'),
        assignment('by-manager', MANAGER_EMAIL)
      )
    );
    await assertFails(
      setDoc(
        doc(as(TEACHER_EMAIL), ASSIGNMENTS, 'a5'),
        assignment('by-author', AUTHOR_EMAIL)
      )
    );
  });

  it('shows staff only assignments that name nobody or name them', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, ASSIGNMENTS, 'open'),
        assignment('by-author', AUTHOR_EMAIL)
      );
      await setDoc(doc(db, ASSIGNMENTS, 'named'), {
        ...assignment('by-author', AUTHOR_EMAIL),
        positionIds: [],
        emails: [TEACHER_EMAIL],
      });
    });
    const teacher = as(TEACHER_EMAIL);
    const ref = collection(teacher, ASSIGNMENTS);
    await assertSucceeds(getDocs(query(ref, where('emails', '==', []))));
    await assertSucceeds(
      getDocs(query(ref, where('emails', 'array-contains', TEACHER_EMAIL)))
    );
    await assertSucceeds(getDoc(doc(teacher, ASSIGNMENTS, 'named')));
    await assertFails(getDocs(ref));

    const other = as(OTHER_EMAIL);
    await assertFails(getDoc(doc(other, ASSIGNMENTS, 'named')));
    await assertSucceeds(getDoc(doc(other, ASSIGNMENTS, 'open')));
    await assertFails(
      getDocs(
        query(
          collection(as(STUDENT_GOOGLE_EMAIL), ASSIGNMENTS),
          where('emails', '==', [])
        )
      )
    );
  });

  it("lets a module's editors read all its assignments", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), ASSIGNMENTS, 'named'), {
        ...assignment('by-author', AUTHOR_EMAIL),
        emails: [TEACHER_EMAIL],
      });
    });
    const byModule = (email: string) =>
      getDocs(
        query(
          collection(as(email), ASSIGNMENTS),
          where('moduleId', '==', 'by-author'),
          where('ownerEmail', '==', AUTHOR_EMAIL)
        )
      );
    await assertSucceeds(byModule(AUTHOR_EMAIL));
    await assertSucceeds(byModule(MANAGER_EMAIL));
    await assertSucceeds(byModule(ADMIN_EMAIL));
    await assertFails(byModule(OTHER_EMAIL));
  });
});

describe('pl_progress', () => {
  it('lets a person read only their own progress and nobody write it', async () => {
    const mine = `pl_progress/${TEACHER_EMAIL}/items`;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), mine, 'by-author'), {
        state: 'in-progress',
        parts: {},
      });
    });
    const db = as(TEACHER_EMAIL);
    await assertSucceeds(getDocs(collection(db, mine)));
    await assertFails(
      setDoc(doc(db, mine, 'by-author'), { state: 'completed', parts: {} })
    );
    await assertFails(getDocs(collection(as(AUTHOR_EMAIL), mine)));
    await assertFails(getDocs(collection(as(ADMIN_EMAIL), mine)));
  });
});

describe('pl_sessions', () => {
  it('lets district staff read a module session map and nobody write it', async () => {
    const path = 'pl_sessions/by-author';
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), path), { parts: {} });
    });
    await assertSucceeds(getDoc(doc(as(TEACHER_EMAIL), path)));
    await assertFails(setDoc(doc(as(AUTHOR_EMAIL), path), { parts: {} }));
    await assertFails(setDoc(doc(as(ADMIN_EMAIL), path), { parts: {} }));
    await assertFails(
      getDoc(
        doc(
          testEnv
            .authenticatedContext('kid', google(STUDENT_GOOGLE_EMAIL))
            .firestore(),
          path
        )
      )
    );
  });
});

describe('pl_records', () => {
  it('lets only the owner read a record and nobody write one', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'pl_records/r1'), {
        email: TEACHER_EMAIL,
        title: 'Mandated reporter',
      });
    });
    const mine = as(TEACHER_EMAIL);
    await assertSucceeds(getDoc(doc(mine, 'pl_records/r1')));
    await assertSucceeds(
      getDocs(
        query(
          collection(mine, 'pl_records'),
          where('email', '==', TEACHER_EMAIL)
        )
      )
    );
    await assertFails(getDocs(collection(mine, 'pl_records')));
    await assertFails(getDoc(doc(as(OTHER_EMAIL), 'pl_records/r1')));
    await assertFails(getDoc(doc(as(MANAGER_EMAIL), 'pl_records/r1')));
    await assertFails(
      setDoc(doc(mine, 'pl_records/r2'), { email: TEACHER_EMAIL, title: 'x' })
    );
    await assertFails(
      setDoc(doc(as(ADMIN_EMAIL), 'pl_records/r1'), { email: TEACHER_EMAIL })
    );
  });
});

describe('pl_certificates', () => {
  const path = 'pl_certificates/ABCDEFGHJKMN';
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), path), {
        code: 'ABCDEFGHJKMN',
        title: 'Mandated reporter',
      });
    });
  });

  it('lets anyone open a certificate by its code', async () => {
    await assertSucceeds(
      getDoc(doc(testEnv.unauthenticatedContext().firestore(), path))
    );
    await assertSucceeds(getDoc(doc(as(TEACHER_EMAIL), path)));
  });

  it('denies listing certificates to everyone but admins', async () => {
    await assertFails(
      getDocs(
        collection(
          testEnv.unauthenticatedContext().firestore(),
          'pl_certificates'
        )
      )
    );
    await assertFails(
      getDocs(collection(as(TEACHER_EMAIL), 'pl_certificates'))
    );
    await assertFails(
      getDocs(collection(as(MANAGER_EMAIL), 'pl_certificates'))
    );
    await assertSucceeds(
      getDocs(collection(as(ADMIN_EMAIL), 'pl_certificates'))
    );
  });

  it('lets nobody write a certificate', async () => {
    await assertFails(
      setDoc(doc(as(TEACHER_EMAIL), 'pl_certificates/FAKEFAKEFAKE'), {
        title: 'x',
      })
    );
    await assertFails(setDoc(doc(as(ADMIN_EMAIL), path), { title: 'x' }));
  });
});
