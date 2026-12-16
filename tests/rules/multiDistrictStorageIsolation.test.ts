// Storage half of multiDistrictIsolation.test.ts: student media, paper scans, wall photos, project uploads and teacher files stay in their district.
// Cases the rules still allow are listed in KNOWN_GAPS and run as it.fails, so closing a gap turns the suite red until its entry is removed.
//
// Requires the Firestore and Storage emulators. Invoke via `pnpm run test:rules`.

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, type Firestore } from 'firebase/firestore';
import {
  deleteObject,
  getBytes,
  ref,
  uploadBytes,
  type FirebaseStorage,
} from 'firebase/storage';

// The emulator's own project: Storage rules resolve firestore.get() and exists() only there, so the staff and admin lookups run for real.
const PROJECT_ID = 'demo-spartboard-rules';

type District = 'orono' | 'lakeview';
const DISTRICTS: readonly District[] = ['orono', 'lakeview'];
const DOMAIN: Record<District, string> = {
  orono: 'orono.k12.mn.us',
  lakeview: 'lakeview.k12.mn.us',
};
const other = (d: District): District => (d === 'orono' ? 'lakeview' : 'orono');

type Role = 'teacher' | 'admin' | 'building' | 'student';
// `building` is a building_admin: organizationMembersSync mirrors Orono's into /admins as a non-site admin.
const ROLES: readonly Role[] = ['teacher', 'admin', 'building', 'student'];
// Ids carry an `mdis-` prefix so they never meet another suite's docs in this shared project.
const uidOf = (d: District, r: Role) => `mdis-${d}-${r}`;
const emailOf = (d: District, r: Exclude<Role, 'student'>) =>
  `mdis.${r}@${DOMAIN[d]}`;
const SUPER_ADMIN_EMAIL = 'mdis.super@orono.k12.mn.us';
const CLASS_ID = 'mdis-class-101';

const FIRESTORE_RULES = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);
const STORAGE_RULES = fileURLToPath(
  new URL('../../storage.rules', import.meta.url)
);

const hostPort = (envValue: string | undefined, fallbackPort: number) => {
  const [host, port] = envValue ? envValue.split(':') : [];
  return {
    host: host || '127.0.0.1',
    port: port ? Number(port) : fallbackPort,
  };
};

let testEnv: RulesTestEnvironment;

function tokenFor(d: District, r: Role): TokenOptions {
  if (r === 'student') {
    return {
      studentRole: true,
      classIds: [CLASS_ID],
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

// Each handle remembers its district, so an upload carries the orgId metadata that district's writers stamp.
const uploaderDistrict = new WeakMap<FirebaseStorage, District>();
const tagged = (st: FirebaseStorage, d: District): FirebaseStorage => {
  uploaderDistrict.set(st, d);
  return st;
};
/** The custom metadata a writer in `d` stamps: none in Orono. */
const stampOf = (d: District | undefined) =>
  d && d !== 'orono' ? { customMetadata: { orgId: d } } : {};

const as = (d: District, r: Role): FirebaseStorage =>
  tagged(
    testEnv.authenticatedContext(uidOf(d, r), tokenFor(d, r)).storage(),
    d
  );

const asSuperAdmin = (): FirebaseStorage =>
  testEnv
    .authenticatedContext('mdis-super', {
      email: SUPER_ADMIN_EMAIL,
      email_verified: true,
      studentRole: false,
      orgId: 'orono',
      firebase: { sign_in_provider: 'google.com' },
    })
    .storage();

/** A super admin's View as tab on district `d`'s teacher (read-only unless `ro` is false). */
const asViewAs = (
  d: District,
  ro = true,
  sid = `mdis-view-${d}`
): FirebaseStorage => tagged(viewAsStorage(d, ro, sid), d);
const viewAsStorage = (d: District, ro: boolean, sid: string) =>
  testEnv
    .authenticatedContext(uidOf(d, 'teacher'), {
      ...tokenFor(d, 'teacher'),
      firebase: { sign_in_provider: 'custom' },
      viewAs: {
        by: SUPER_ADMIN_EMAIL,
        sid,
        ro,
        adminTarget: false,
        exp: Date.now() + 30 * 60 * 1000,
      },
    })
    .storage();

/** A joiner with no district claim, as an anonymous code join signs in. */
const anonOf = (d: District) => `mdis-${d}-anon`;
const asAnon = (d: District): FirebaseStorage =>
  testEnv
    .authenticatedContext(anonOf(d), {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .storage();
const teacherOf = (d: District) => uidOf(d, 'teacher');
const studentOf = (d: District) => uidOf(d, 'student');
const quizSession = (d: District) => `mdis-${d}-quiz`;
const wallSession = (d: District) => `${teacherOf(d)}_wall`;
const projectRun = (d: District) => `${teacherOf(d)}_project`;
const plcOf = (d: District) => `mdis-${d}-plc`;

/** Stored objects one district owns, and which of its own roles may read each. */
interface OwnedObject {
  label: string;
  path: (d: District) => string;
  reader: Role | 'none';
}

const OWNED_OBJECTS: OwnedObject[] = [
  {
    label: 'quiz response recording',
    path: (d) =>
      `quiz_response_media/${quizSession(d)}/${studentOf(d)}/take.webm`,
    reader: 'teacher',
  },
  {
    label: 'Activity Wall photo',
    path: (d) => `activity_wall_photos/${wallSession(d)}/photo.png`,
    reader: 'teacher',
  },
  {
    label: 'Activity Wall post media',
    path: (d) =>
      `activity_wall_media/${wallSession(d)}/${studentOf(d)}/photo.png`,
    reader: 'teacher',
  },
  {
    label: 'project upload',
    path: (d) => `project_uploads/${projectRun(d)}/group-1/upload-1/work.pdf`,
    reader: 'teacher',
  },
  {
    label: 'paper scan page',
    path: (d) => `paper_pages/${teacherOf(d)}/scan-1/1/1.webp`,
    reader: 'none',
  },
  {
    label: 'handwritten answer crop',
    path: (d) => `paper_written_crops/${teacherOf(d)}/scan-1/1/q1.webp`,
    reader: 'none',
  },
  ...['screenshots', 'stickers', 'display_images', 'notebooks', 'pdfs'].map(
    (folder): OwnedObject => ({
      label: `teacher ${folder}`,
      path: (d) =>
        `users/${teacherOf(d)}/${folder}/file.${folder === 'pdfs' ? 'pdf' : 'png'}`,
      reader: 'teacher',
    })
  ),
  {
    label: 'PLC meeting recording',
    path: (d) => `plc_meeting_audio/${plcOf(d)}/rec-1/0/0.webm`,
    reader: 'teacher',
  },
  {
    label: 'PLC norming clip',
    path: (d) => `plc_norming_media/${plcOf(d)}/clip.webm`,
    reader: 'teacher',
  },
  {
    label: 'web tour picture',
    path: (d) => `web_tour_pictures/mdis-${d}-tour/step.png`,
    reader: 'teacher',
  },
  {
    label: 'district library picture',
    path: (d) => `district_library/mdis-${d}-item/q1.png`,
    reader: 'teacher',
  },
  {
    label: 'teacher background',
    path: (d) => `users/${teacherOf(d)}/backgrounds/bg.png`,
    reader: 'teacher',
  },
  {
    label: 'hotspot image',
    path: (d) => `users/${teacherOf(d)}/hotspot_images/map.png`,
    reader: 'teacher',
  },
];

/** Firestore docs the Storage rules read, per district. */
function firestoreFixtures(
  d: District
): Record<string, Record<string, unknown>> {
  const teacher = teacherOf(d);
  const student = studentOf(d);
  return {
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
    [`organizations/${d}/members/${emailOf(d, 'building')}`]: {
      email: emailOf(d, 'building'),
      orgId: d,
      roleId: 'building_admin',
      status: 'active',
    },
    [`plcs/${plcOf(d)}`]: {
      orgId: d,
      memberUids: [teacher],
      members: { [teacher]: { role: 'editor' } },
    },
    [`plcs/${plcOf(d)}/recordings/rec-1`]: { recorderUid: teacher },
    [`view_as_sessions/mdis-view-ended-${d}`]: {
      by: SUPER_ADMIN_EMAIL,
      targetUid: teacher,
      endedAt: Date.now(),
    },
    [`quiz_sessions/${quizSession(d)}`]: {
      teacherUid: teacher,
      classIds: [CLASS_ID],
      orgId: d,
    },
    [`quiz_sessions/${quizSession(d)}/responses/${student}`]: {
      studentUid: student,
      status: 'submitted',
    },
    [`quiz_sessions/${quizSession(d)}/responses/${anonOf(d)}`]: {
      studentUid: anonOf(d),
      status: 'in-progress',
    },
    [`activity_wall_sessions/${wallSession(d)}`]: {
      teacherUid: teacher,
      classIds: [CLASS_ID],
      orgId: d,
    },
    [`activity_wall_sessions/${wallSession(d)}/submissions/${student}`]: {
      authorUid: student,
      status: 'approved',
    },
    [`project_runs/${projectRun(d)}`]: {
      teacherUid: teacher,
      acceptingUpdates: true,
      orgId: d,
    },
    [`project_runs/${projectRun(d)}/groups/group-1`]: {
      memberUids: [student],
      submittedAt: 0,
    },
    [`view_as_sessions/mdis-view-${d}`]: {
      by: SUPER_ADMIN_EMAIL,
      targetUid: teacher,
      endedAt: null,
    },
  };
}

beforeAll(async () => {
  if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== PROJECT_ID)
    throw new Error(`Run the emulators with --project ${PROJECT_ID}.`);
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(FIRESTORE_RULES, 'utf8'),
      ...hostPort(process.env.FIRESTORE_EMULATOR_HOST, 8080),
    },
    storage: {
      rules: readFileSync(STORAGE_RULES, 'utf8'),
      ...hostPort(process.env.FIREBASE_STORAGE_EMULATOR_HOST, 9199),
    },
  });
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    const writes: Promise<unknown>[] = [];
    for (const d of DISTRICTS) {
      for (const [path, data] of Object.entries(firestoreFixtures(d)))
        writes.push(setDoc(doc(db, path), data));
    }
    // Orono's domain admin as organizationMembersSync mirrors it; another district's admin never gets an /admins doc.
    writes.push(
      setDoc(doc(db, `admins/${emailOf('orono', 'admin')}`), {
        source: 'organizationMembersSync',
        orgId: 'orono',
        roleId: 'domain_admin',
      }),
      setDoc(doc(db, `admins/${emailOf('orono', 'building')}`), {
        source: 'organizationMembersSync',
        orgId: 'orono',
        roleId: 'building_admin',
      }),
      setDoc(doc(db, `admins/${SUPER_ADMIN_EMAIL}`), {
        email: SUPER_ADMIN_EMAIL,
      }),
      setDoc(doc(db, `organizations/orono/members/${SUPER_ADMIN_EMAIL}`), {
        email: SUPER_ADMIN_EMAIL,
        orgId: 'orono',
        roleId: 'super_admin',
        status: 'active',
      })
    );
    await Promise.all(writes);
  });
  await reseedObjects();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

async function seedObject(path: string): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await uploadBytes(ref(ctx.storage(), path), new Uint8Array(16), {
      ...stampOf(path.includes('lakeview') ? 'lakeview' : 'orono'),
      contentType: path.endsWith('.pdf')
        ? 'application/pdf'
        : path.endsWith('.webm')
          ? 'audio/webm'
          : path.endsWith('.webp')
            ? 'image/webp'
            : 'image/png',
    });
  });
}

async function reseedObjects(): Promise<void> {
  await Promise.all(
    DISTRICTS.flatMap((d) => OWNED_OBJECTS.map((o) => seedObject(o.path(d))))
  );
}

/** Cases whose result is wrong today (a leak allowed, or a district refused its own files); each runs as it.fails until its line is deleted. None are open. */
const KNOWN_GAPS: Record<string, string> = {};

function denies(name: string, fn: () => Promise<unknown>): void {
  const gap = KNOWN_GAPS[name];
  if (gap) it.fails(`${name} [known gap: ${gap}]`, fn);
  else it(name, fn);
}

/** Deletes as `st`, then puts the object back whatever happened. */
async function tryDelete(st: FirebaseStorage, path: string): Promise<void> {
  try {
    await assertFails(deleteObject(ref(st, path)));
  } finally {
    await seedObject(path);
  }
}

const upload = (st: FirebaseStorage, path: string, contentType: string) =>
  uploadBytes(ref(st, path), new Uint8Array(16), {
    contentType,
    ...stampOf(uploaderDistrict.get(st)),
  });

describe('stored files are readable by their own district', () => {
  for (const d of DISTRICTS) {
    for (const item of OWNED_OBJECTS) {
      if (item.reader === 'none') continue;
      denies(`${d} ${item.reader} reads its own ${item.label}`, async () => {
        await assertSucceeds(
          getBytes(ref(as(d, item.reader as Role), item.path(d)))
        );
      });
    }
    denies(`${d} teacher uploads its own background`, async () => {
      await assertSucceeds(
        upload(
          as(d, 'teacher'),
          `users/${teacherOf(d)}/backgrounds/new-${d}.png`,
          'image/png'
        )
      );
    });
    denies(`${d} teacher uploads its own paper scan page`, async () => {
      await assertSucceeds(
        upload(
          as(d, 'teacher'),
          `paper_pages/${teacherOf(d)}/scan-new/1/1.webp`,
          'image/webp'
        )
      );
    });
  }
});

describe('no district reads, deletes or plants another district’s files', () => {
  for (const victim of DISTRICTS) {
    const attacker = other(victim);
    for (const item of OWNED_OBJECTS) {
      for (const role of ROLES) {
        denies(
          `${attacker} ${role} cannot read ${victim} ${item.label}`,
          async () => {
            await assertFails(
              getBytes(ref(as(attacker, role), item.path(victim)))
            );
          }
        );
        denies(
          `${attacker} ${role} cannot delete ${victim} ${item.label}`,
          async () => {
            await tryDelete(as(attacker, role), item.path(victim));
          }
        );
      }
    }
    for (const role of ROLES) {
      denies(
        `${attacker} ${role} cannot add a recording to a ${victim} student’s response`,
        async () => {
          await assertFails(
            upload(
              as(attacker, role),
              `quiz_response_media/${quizSession(victim)}/${studentOf(victim)}/planted.webm`,
              'audio/webm'
            )
          );
        }
      );
      denies(
        `${attacker} ${role} cannot add audio to a ${victim} PLC recording`,
        async () => {
          await assertFails(
            upload(
              as(attacker, role),
              `plc_meeting_audio/${plcOf(victim)}/rec-1/1/1.webm`,
              'audio/webm'
            )
          );
        }
      );
      denies(
        `${attacker} ${role} cannot add a file to a ${victim} project group`,
        async () => {
          await assertFails(
            upload(
              as(attacker, role),
              `project_uploads/${projectRun(victim)}/group-1/planted/work.pdf`,
              'application/pdf'
            )
          );
        }
      );
      denies(
        `${attacker} ${role} cannot put a paper scan in a ${victim} teacher’s folder`,
        async () => {
          await assertFails(
            upload(
              as(attacker, role),
              `paper_pages/${teacherOf(victim)}/scan-planted/1/1.webp`,
              'image/webp'
            )
          );
        }
      );
    }
  }
});

describe('View as stays inside the viewed teacher’s district', () => {
  for (const d of DISTRICTS) {
    const o = other(d);
    it(`a View as tab on the ${d} teacher reads that teacher’s files`, async () => {
      await assertSucceeds(
        getBytes(ref(asViewAs(d), `users/${teacherOf(d)}/backgrounds/bg.png`))
      );
    });
    for (const item of OWNED_OBJECTS) {
      denies(
        `a View as tab on the ${d} teacher cannot read ${o} ${item.label}`,
        async () => {
          await assertFails(getBytes(ref(asViewAs(d), item.path(o))));
        }
      );
    }
    denies(
      `an unlocked View as tab on the ${d} teacher uploads to that teacher’s folder`,
      async () => {
        await assertSucceeds(
          upload(
            asViewAs(d, false),
            `users/${teacherOf(d)}/backgrounds/viewas-${d}.png`,
            'image/png'
          )
        );
      }
    );
    denies(
      `an unlocked View as tab on the ${d} teacher cannot plant in ${o}`,
      async () => {
        await assertFails(
          upload(
            asViewAs(d, false),
            `users/${teacherOf(o)}/backgrounds/viewas-${o}.png`,
            'image/png'
          )
        );
      }
    );
  }
});

describe('View as write locks (Orono, the district that can upload today)', () => {
  it('a read-only tab cannot upload', async () => {
    await assertFails(
      upload(
        asViewAs('orono'),
        `users/${teacherOf('orono')}/backgrounds/ro.png`,
        'image/png'
      )
    );
  });
  it('an unlocked tab cannot upload once the session has ended', async () => {
    await assertFails(
      upload(
        asViewAs('orono', false, 'mdis-view-ended-orono'),
        `users/${teacherOf('orono')}/backgrounds/ended.png`,
        'image/png'
      )
    );
  });
});

describe('super admins keep their reach across districts', () => {
  for (const d of DISTRICTS) {
    it(`reads ${d} quiz recordings and project uploads`, async () => {
      for (const item of OWNED_OBJECTS.filter((o) =>
        ['quiz response recording', 'project upload'].includes(o.label)
      )) {
        await assertSucceeds(getBytes(ref(asSuperAdmin(), item.path(d))));
      }
    });
  }
});

describe('a joiner without the district claim stamps the session district', () => {
  const path = (d: District, name: string) =>
    `quiz_response_media/${quizSession(d)}/${anonOf(d)}/${name}.webm`;
  const put = (d: District, name: string, orgId?: string) =>
    uploadBytes(ref(asAnon(d), path(d, name)), new Uint8Array(16), {
      contentType: 'audio/webm',
      ...(orgId ? { customMetadata: { orgId } } : {}),
    });
  it('an Orono joiner uploads with no stamp, as today', async () => {
    await assertSucceeds(put('orono', 'take-1'));
  });
  it('a lakeview joiner uploads stamped with the session district', async () => {
    await assertSucceeds(put('lakeview', 'take-1', 'lakeview'));
  });
  it('a joiner cannot stamp a district its session is not in', async () => {
    await assertFails(put('orono', 'take-2', 'lakeview'));
    await assertFails(put('lakeview', 'take-2', 'elsewhere'));
  });
  it("Orono's domain admin cannot read the lakeview joiner's take", async () => {
    await assertFails(
      getBytes(ref(as('orono', 'admin'), path('lakeview', 'take-1')))
    );
  });
  it('a super admin reads it', async () => {
    await assertSucceeds(
      getBytes(ref(asSuperAdmin(), path('lakeview', 'take-1')))
    );
  });
});

describe('an admin with no orgId claim yet counts as Orono only on an Orono address (AB-524)', () => {
  const CLAIMLESS = 'mdis.claimless@lakeview.k12.mn.us';
  const hotspot = (d: District) =>
    `users/${teacherOf(d)}/hotspot_images/pic.png`;
  const asClaimless = (email: string, orgId?: District): FirebaseStorage =>
    testEnv
      .authenticatedContext('mdis-claimless', {
        email,
        email_verified: true,
        studentRole: false,
        ...(orgId ? { orgId } : {}),
        firebase: { sign_in_provider: 'google.com' },
      })
      .storage();
  beforeAll(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      // A lakeview address holding an Orono admin role, the only way the sync gives it an /admins doc.
      await setDoc(
        doc(ctx.firestore() as unknown as Firestore, `admins/${CLAIMLESS}`),
        {
          source: 'organizationMembersSync',
          orgId: 'orono',
          roleId: 'domain_admin',
        }
      );
    });
    await Promise.all(DISTRICTS.map((d) => seedObject(hotspot(d))));
  });
  it("ZERO CHANGE: Orono's domain admin with no claim reads an Orono file", async () => {
    await assertSucceeds(
      getBytes(ref(asClaimless(emailOf('orono', 'admin')), hotspot('orono')))
    );
  });
  it("ZERO CHANGE: Orono's domain admin with no claim uploads an admin file", async () => {
    await assertSucceeds(
      uploadBytes(
        ref(
          asClaimless(emailOf('orono', 'admin')),
          'admin_stickers/mdis-ab524.png'
        ),
        new Uint8Array(16),
        { contentType: 'image/png' }
      )
    );
  });
  it('SECURITY: a lakeview address with no claim uploads no admin file', async () => {
    await assertFails(
      uploadBytes(
        ref(asClaimless(CLAIMLESS), 'admin_stickers/mdis-ab524-x.png'),
        new Uint8Array(16),
        { contentType: 'image/png' }
      )
    );
  });
  it('SECURITY: a lakeview address with no claim reads no Orono file', async () => {
    await assertFails(getBytes(ref(asClaimless(CLAIMLESS), hotspot('orono'))));
    await assertFails(
      getBytes(ref(asClaimless(CLAIMLESS), hotspot('lakeview')))
    );
  });
  it('once its claim lands it reads its own district only', async () => {
    const st = asClaimless(CLAIMLESS, 'lakeview');
    await assertSucceeds(getBytes(ref(st, hotspot('lakeview'))));
    await assertFails(getBytes(ref(st, hotspot('orono'))));
  });
});
