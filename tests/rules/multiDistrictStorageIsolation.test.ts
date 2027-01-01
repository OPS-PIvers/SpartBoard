import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  listAll,
  ref,
  uploadBytes,
  type FirebaseStorage,
} from 'firebase/storage';

const PROJECT_ID = 'demo-spartboard-rules';

type District = 'orono' | 'lakeview';
const DISTRICTS: readonly District[] = ['orono', 'lakeview'];
const DOMAIN: Record<District, string> = {
  orono: 'orono.k12.mn.us',
  lakeview: 'lakeview.k12.mn.us',
};
const other = (d: District): District => (d === 'orono' ? 'lakeview' : 'orono');

type Role = 'teacher' | 'admin' | 'building' | 'student';
const ROLES: readonly Role[] = ['teacher', 'admin', 'building', 'student'];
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

const uploaderDistrict = new WeakMap<FirebaseStorage, District>();
const tagged = (st: FirebaseStorage, d: District): FirebaseStorage => {
  uploaderDistrict.set(st, d);
  return st;
};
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

const KNOWN_GAPS: Record<string, string> = {};

function denies(name: string, fn: () => Promise<unknown>): void {
  const gap = KNOWN_GAPS[name];
  if (gap) it.fails(`${name} [known gap: ${gap}]`, fn);
  else it(name, fn);
}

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

describe('wall and project joiners without the claim stamp the parent’s district (AB-514)', () => {
  const guestWall = (d: District) => `${teacherOf(d)}_mdis-guest-wall`;
  const guestRun = (d: District) => `${teacherOf(d)}_mdis-guest-run`;
  beforeAll(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      for (const d of DISTRICTS) {
        const district = d === 'orono' ? {} : { orgId: d };
        await setDoc(doc(db, `activity_wall_sessions/${guestWall(d)}`), {
          teacherUid: teacherOf(d),
          allowGuests: true,
          allowedTypes: { photo: true },
          ...district,
        });
        await setDoc(doc(db, `project_runs/${guestRun(d)}`), {
          teacherUid: teacherOf(d),
          acceptingUpdates: true,
          ...district,
        });
        await setDoc(doc(db, `project_runs/${guestRun(d)}/groups/g1`), {
          memberUids: [anonOf(d)],
          submittedAt: 0,
        });
      }
    });
  });
  const FOLDERS: readonly [string, (d: District) => string][] = [
    [
      'wall photo',
      (d) => `activity_wall_media/${guestWall(d)}/${anonOf(d)}__1`,
    ],
    ['project file', (d) => `project_uploads/${guestRun(d)}/g1/u1`],
  ];
  for (const [label, folder] of FOLDERS) {
    const put = (d: District, name: string, orgId?: string) =>
      uploadBytes(
        ref(asAnon(d), `${folder(d)}/${name}.png`),
        new Uint8Array(16),
        {
          contentType: 'image/png',
          ...(orgId ? { customMetadata: { orgId } } : {}),
        }
      );
    it(`${label}: an Orono joiner uploads with no stamp, as today`, async () => {
      await assertSucceeds(put('orono', 'ok'));
    });
    it(`${label}: a lakeview joiner uploads stamped lakeview`, async () => {
      await assertSucceeds(put('lakeview', 'ok', 'lakeview'));
    });
    it(`${label}: a joiner cannot stamp another district`, async () => {
      await assertFails(put('orono', 'bad', 'lakeview'));
      await assertFails(put('lakeview', 'bad', 'elsewhere'));
    });
  }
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

describe('admin folder lists stay inside the admin’s district (AB-527)', () => {
  const libraryItem = (d: District) => `mdis-list-${d}-item`;
  const libraryFolder = (d: District) => `district_library/${libraryItem(d)}`;
  const SHARED_FOLDERS = [
    'admin_weather/range-1',
    'admin_stickers',
    'admin_work_symbols',
    'admin_catalyst_icons',
    'catalyst/images/routine-1',
    'admin_music_thumbnails/uid-1',
    'admin_logos',
    'admin_backgrounds/mdis-bg',
    'global_pdfs',
  ];
  const teacherFolders = (d: District) => [
    ...[
      'backgrounds',
      'screenshots',
      'stickers',
      'display_images',
      'hotspot_images',
      'instructional',
      'notebooks',
      'pdfs',
    ].map((folder) => `users/${teacherOf(d)}/${folder}`),
    `activity_wall_photos/${wallSession(d)}`,
    `activity_wall_media/${wallSession(d)}/${studentOf(d)}`,
    `quiz_response_media/${quizSession(d)}/${studentOf(d)}`,
    `project_uploads/${projectRun(d)}/group-1/upload-1`,
  ];
  const list = (st: FirebaseStorage, folder: string) =>
    listAll(ref(st, folder));

  beforeAll(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      await setDoc(doc(db, `district_library/${libraryItem('orono')}`), {
        id: libraryItem('orono'),
      });
      await setDoc(doc(db, `district_library/${libraryItem('lakeview')}`), {
        id: libraryItem('lakeview'),
        orgId: 'lakeview',
      });
      await setDoc(doc(db, 'admin_backgrounds/mdis-bg'), {
        accessLevel: 'admin',
      });
    });
    await Promise.all([
      ...DISTRICTS.map((d) => seedObject(`${libraryFolder(d)}/v1/q1.png`)),
      ...SHARED_FOLDERS.map((f) => seedObject(`${f}/lakeview.png`)),
    ]);
  });

  it("Orono's domain admin lists an Orono library item's pictures", async () => {
    const { prefixes } = await list(
      as('orono', 'admin'),
      libraryFolder('orono')
    );
    expect(prefixes.map((p) => p.name)).toEqual(['v1']);
    const { items } = await list(
      as('orono', 'admin'),
      `${libraryFolder('orono')}/v1`
    );
    expect(items.map((i) => i.name)).toEqual(['q1.png']);
  });

  it("Orono's domain admin cannot list a lakeview library item's pictures", async () => {
    const st = as('orono', 'admin');
    await assertFails(list(st, libraryFolder('lakeview')));
    await assertFails(list(st, `${libraryFolder('lakeview')}/v1`));
    await assertFails(list(st, 'district_library'));
    await assertFails(list(st, 'district_library/mdis-no-such-item'));
  });

  it('a library folder holds only its item’s district', async () => {
    const put = (st: FirebaseStorage, folder: string, orgId?: District) =>
      uploadBytes(ref(st, `${folder}/v2/q1.png`), new Uint8Array(16), {
        contentType: 'image/png',
        ...stampOf(orgId),
      });
    const orono = libraryFolder('orono');
    const lakeview = libraryFolder('lakeview');
    await assertSucceeds(put(as('orono', 'admin'), orono));
    await assertSucceeds(put(asSuperAdmin(), orono));
    await assertSucceeds(put(asSuperAdmin(), lakeview, 'lakeview'));
    await assertFails(put(asSuperAdmin(), orono, 'lakeview'));
    await assertFails(put(asSuperAdmin(), lakeview));
    await assertFails(
      put(asSuperAdmin(), 'district_library/mdis-no-such-item', 'lakeview')
    );
  });

  it("lakeview's domain admin manages its own library pictures only (AB-915)", async () => {
    const st = as('lakeview', 'admin');
    const put = (folder: string, orgId?: District) =>
      uploadBytes(ref(st, `${folder}/v3/q1.png`), new Uint8Array(16), {
        contentType: 'image/png',
        ...(orgId ? { customMetadata: { orgId } } : {}),
      });
    const mine = libraryFolder('lakeview');
    const theirs = libraryFolder('orono');
    await assertSucceeds(put(mine, 'lakeview'));
    await assertSucceeds(list(st, mine));
    await assertSucceeds(getBytes(ref(st, `${mine}/v3/q1.png`)));
    await assertFails(
      getBytes(ref(as('orono', 'teacher'), `${mine}/v3/q1.png`))
    );
    await assertFails(
      deleteObject(ref(as('orono', 'admin'), `${mine}/v3/q1.png`))
    );
    await assertSucceeds(deleteObject(ref(st, `${mine}/v3/q1.png`)));
    await assertFails(put(mine));
    await assertFails(put(theirs));
    await assertFails(put(theirs, 'lakeview'));
    await assertFails(list(st, theirs));
    await assertFails(deleteObject(ref(st, `${theirs}/v1/q1.png`)));
    for (const role of ['teacher', 'building'] as const)
      await assertFails(list(as('lakeview', role), mine));
  });

  it.each(SHARED_FOLDERS)('only a super admin lists %s', async (folder) => {
    await assertSucceeds(list(asSuperAdmin(), folder));
    for (const d of DISTRICTS)
      for (const role of ROLES) await assertFails(list(as(d, role), folder));
  });

  it.each(DISTRICTS.flatMap(teacherFolders))(
    'district admins cannot list %s, a super admin can',
    async (folder) => {
      await assertSucceeds(list(asSuperAdmin(), folder));
      for (const d of DISTRICTS)
        for (const role of ['admin', 'building'] as const)
          await assertFails(list(as(d, role), folder));
    }
  );

  it.each(DISTRICTS)(
    'a %s teacher still lists their own folders',
    async (d) => {
      for (const folder of teacherFolders(d))
        await assertSucceeds(list(as(d, 'teacher'), folder));
    }
  );

  it.each(['admin', 'building'] as const)(
    "Orono's %s still lists a web tour's pictures, the one list the app makes",
    async (role) => {
      await assertSucceeds(
        list(as('orono', role), 'web_tour_pictures/mdis-orono-tour')
      );
    }
  );
});

describe("web tour pictures stay in the tour's district (AB-904)", () => {
  const LAKEVIEW_ADMIN = 'mdis.synced@lakeview.k12.mn.us';
  const AUTHOR = 'mdis.author@orono.k12.mn.us';
  const tourOf = (d: District) => `mdis-ab904-${d}`;
  const folderOf = (d: District) => `web_tour_pictures/${tourOf(d)}`;
  const pictureOf = (d: District) => `${folderOf(d)}/step.png`;
  const NO_DRAFT = 'web_tour_pictures/mdis-ab904-lakeview-no-draft';
  const signedIn = (uid: string, email: string, orgId?: District) =>
    testEnv
      .authenticatedContext(uid, {
        email,
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
        ...(orgId ? { orgId } : {}),
      })
      .storage();
  const lakeviewAdmin = () =>
    signedIn('mdis-lakeview-synced', LAKEVIEW_ADMIN, 'lakeview');
  const author = () => signedIn('mdis-author', AUTHOR);
  const list = async (st: FirebaseStorage, folder: string) =>
    (await listAll(ref(st, folder))).items.map((i) => i.name);

  beforeAll(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      await setDoc(doc(db, `admins/${LAKEVIEW_ADMIN}`), {
        source: 'organizationMembersSync',
        orgId: 'lakeview',
        roleId: 'domain_admin',
      });
      await setDoc(doc(db, `tour_authors/${AUTHOR}`), { addedAt: 1 });
      await setDoc(doc(db, `organizations/orono/members/${AUTHOR}`), {
        email: AUTHOR,
        orgId: 'orono',
        roleId: 'teacher',
        status: 'active',
      });
      await setDoc(doc(db, `building_web_tours/${tourOf('orono')}`), {
        surface: 'web',
      });
      await setDoc(doc(db, `building_web_tours/${tourOf('lakeview')}`), {
        surface: 'web',
        orgId: 'lakeview',
      });
    });
    await Promise.all([
      ...DISTRICTS.map((d) => seedObject(pictureOf(d))),
      seedObject(`${NO_DRAFT}/step.png`),
    ]);
  });

  it("SECURITY: a lakeview admin cannot list, read or delete an Orono draft's pictures", async () => {
    await assertFails(list(lakeviewAdmin(), folderOf('orono')));
    await assertFails(getBytes(ref(lakeviewAdmin(), pictureOf('orono'))));
    await tryDelete(lakeviewAdmin(), pictureOf('orono'));
  });

  it("a lakeview admin lists and deletes its own draft's pictures", async () => {
    expect(await list(lakeviewAdmin(), folderOf('lakeview'))).toEqual([
      'step.png',
    ]);
    await assertFails(list(lakeviewAdmin(), NO_DRAFT));
    await assertSucceeds(
      deleteObject(ref(lakeviewAdmin(), pictureOf('lakeview')))
    );
    await seedObject(pictureOf('lakeview'));
  });

  it('SECURITY: with no district claim, a lakeview admin lists and deletes nothing', async () => {
    const st = signedIn('mdis-lakeview-synced', LAKEVIEW_ADMIN);
    for (const d of DISTRICTS) {
      await assertFails(list(st, folderOf(d)));
      await tryDelete(st, pictureOf(d));
    }
  });

  it.each([
    ['admin', () => as('orono', 'admin')],
    ['tour author', author],
  ])("Orono's %s lists and deletes Orono pictures only", async (_who, st) => {
    expect(await list(st(), folderOf('orono'))).toEqual(['step.png']);
    await assertSucceeds(deleteObject(ref(st(), pictureOf('orono'))));
    await seedObject(pictureOf('orono'));
    await tryDelete(st(), pictureOf('lakeview'));
  });

  const UPLOADERS: [string, District, boolean, () => FirebaseStorage][] = [
    ['an Orono tour author', 'orono', false, author],
    ['an Orono domain admin', 'orono', false, () => as('orono', 'admin')],
    ['a lakeview domain admin', 'lakeview', false, lakeviewAdmin],
    ['a super admin', 'orono', true, asSuperAdmin],
  ];
  const UPLOAD_CASES = UPLOADERS.flatMap(([who, home, everywhere, st]) =>
    (['new', 'own', 'other'] as const).flatMap((target) =>
      (['own', 'other'] as const).map((stamp) => ({
        who,
        home,
        st,
        target,
        stamp,
        allowed: everywhere || (stamp === 'own' && target !== 'other'),
      }))
    )
  );
  const CASE_TITLES = {
    new: 'as a new file',
    own: "over their district's picture",
    other: "over another district's picture",
  };

  it.each(
    UPLOAD_CASES.map(
      (c) =>
        [
          `${c.who} ${c.allowed ? 'uploads' : 'cannot upload'} with ${c.stamp === 'own' ? 'their' : "another district's"} stamp ${CASE_TITLES[c.target]}`,
          c,
        ] as const
    )
  )('%s', async (_title, { home, st, target, stamp, allowed }) => {
    const path =
      target === 'new'
        ? `${folderOf(home)}/new.png`
        : pictureOf(target === 'own' ? home : other(home));
    const put = uploadBytes(ref(st(), path), new Uint8Array(16), {
      contentType: 'image/png',
      ...stampOf(stamp === 'own' ? home : other(home)),
    });
    try {
      await (allowed ? assertSucceeds(put) : assertFails(put));
    } finally {
      if (target !== 'new') await seedObject(path);
      else if (allowed)
        await testEnv.withSecurityRulesDisabled((ctx) =>
          deleteObject(ref(ctx.storage(), path))
        );
    }
  });

  it("a super admin lists and deletes every district's pictures", async () => {
    for (const d of DISTRICTS) {
      expect(await list(asSuperAdmin(), folderOf(d))).toEqual(['step.png']);
      await assertSucceeds(deleteObject(ref(asSuperAdmin(), pictureOf(d))));
      await seedObject(pictureOf(d));
    }
  });
});
