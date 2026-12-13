// Rules for web tours (docs/plans/CHROME_EXTENSION.md T6, WEB_TOUR_AUTHORS.md): drafts at building_web_tours for admins and tour authors,
// web snapshots in building_guided_learning_tours for district staff only, and staff-only pictures.
//
// Requires the Firestore and Storage emulators. Invoke via `pnpm run test:rules`.

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
  type RulesTestContext,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import {
  deleteObject,
  getBytes,
  listAll,
  ref,
  uploadBytes,
} from 'firebase/storage';
import {
  INACTIVE_STAFF_EMAIL,
  LEGACY_STUDENT_MEMBER_EMAIL,
  UNKNOWN_STATUS_STAFF_EMAIL,
  STUDENT_GOOGLE_EMAIL,
  seedDistrictStaff,
} from './districtStaffSeed';

const PROJECT_ID = 'spartboard-web-tours-rules-test';
const ADMIN_EMAIL = 'admin@orono.k12.mn.us';
const AUTHOR_EMAIL = 'author@orono.k12.mn.us';
const DRAFTS = 'building_web_tours';
const AUTHORS = 'tour_authors';
const LINKS = 'admin_settings/tour_public_links/tours';
const TOURS = 'building_guided_learning_tours';

const FIRESTORE_RULES = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);
const STORAGE_RULES = fileURLToPath(
  new URL('../../storage.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const hostPort = (envValue: string | undefined, fallbackPort: number) => {
  const [host, port] = envValue ? envValue.split(':') : [];
  return {
    host: host || '127.0.0.1',
    port: port ? Number(port) : fallbackPort,
  };
};

const google = (email: string, verified = true): TokenOptions => ({
  email,
  email_verified: verified,
  firebase: { sign_in_provider: 'google.com' },
});

const asAdmin = () =>
  testEnv.authenticatedContext('admin-uid', google(ADMIN_EMAIL));
const asStaff = () =>
  testEnv.authenticatedContext('staff-uid', google('teacher@orono.k12.mn.us'));
const asAuthor = () =>
  testEnv.authenticatedContext('author-uid', google(AUTHOR_EMAIL));
const asOutsideTeacher = () =>
  testEnv.authenticatedContext('outside-uid', google('teacher@example.com'));
const asUnverifiedStaff = () =>
  testEnv.authenticatedContext('unverified-uid', {
    email: 'teacher@orono.k12.mn.us',
    email_verified: false,
    firebase: { sign_in_provider: 'password' },
  });
// Students and staff share the district domain, so only the member doc tells them apart.
const asStudentGoogle = () =>
  testEnv.authenticatedContext(
    'student-google-uid',
    google(STUDENT_GOOGLE_EMAIL)
  );
const asStudentNamedGoogle = () =>
  testEnv.authenticatedContext(
    'student-named-uid',
    google('jordan.kid@orono.k12.mn.us')
  );
const asLegacyStudentMember = () =>
  testEnv.authenticatedContext(
    'legacy-student-uid',
    google(LEGACY_STUDENT_MEMBER_EMAIL)
  );
const asInactiveStaff = () =>
  testEnv.authenticatedContext('inactive-uid', google(INACTIVE_STAFF_EMAIL));
const asUnknownStatusStaff = () =>
  testEnv.authenticatedContext(
    'unknown-status-uid',
    google(UNKNOWN_STATUS_STAFF_EMAIL)
  );
const asAnon = () =>
  testEnv.authenticatedContext('anon-uid', {
    firebase: { sign_in_provider: 'anonymous' },
  });
const asStudentRole = () =>
  testEnv.authenticatedContext('sso-student-uid', {
    studentRole: true,
    classIds: ['class-1'],
    firebase: { sign_in_provider: 'custom' },
  });
const asSignedOut = () => testEnv.unauthenticatedContext();

const notStaff = (): RulesTestContext[] => [
  asOutsideTeacher(),
  asUnverifiedStaff(),
  asStudentGoogle(),
  asStudentNamedGoogle(),
  asLegacyStudentMember(),
  asInactiveStaff(),
  asUnknownStatusStaff(),
  asAnon(),
  asStudentRole(),
  asSignedOut(),
];

const draft = { id: 'w1', title: 'Gradebook', mode: 'tour', surface: 'web' };
const webSnapshot = {
  set: { id: 'w1', title: 'Gradebook', steps: [], surface: 'web' },
  surface: 'web',
  publishedAt: 1,
  publishedBy: 'admin-uid',
};
const boardSnapshot = {
  set: { id: 's1', title: 'Boards', steps: [] },
  publishedAt: 1,
  publishedBy: 'admin-uid',
};

const picture = (setId: string, name: string) =>
  `web_tour_pictures/${setId}/${name}`;
// Unique object names, seeded right before use: other Storage suites call clearStorage() in parallel.
let seq = 0;
const seedPicture = async (): Promise<string> => {
  seq += 1;
  const path = picture('w1', `seed-${seq}.png`);
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await uploadBytes(ref(ctx.storage(), path), new Uint8Array(64), {
      contentType: 'image/png',
    });
  });
  return path;
};
const upload = (ctx: RulesTestContext, path: string) =>
  uploadBytes(ref(ctx.storage(), path), new Uint8Array(64), {
    contentType: 'image/png',
  });

beforeAll(async () => {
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
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), { addedAt: 1 });
    await setDoc(doc(db, 'admins/outside-admin@example.com'), { addedAt: 1 });
    await seedDistrictStaff(db, ['teacher@orono.k12.mn.us', AUTHOR_EMAIL]);
    await setDoc(doc(db, `${AUTHORS}/${AUTHOR_EMAIL}`), { addedAt: 1 });
    await setDoc(doc(db, `${DRAFTS}/w1`), draft);
    await setDoc(doc(db, `${TOURS}/w1`), webSnapshot);
    await setDoc(doc(db, `${TOURS}/s1`), boardSnapshot);
    await setDoc(doc(db, `${TOURS}/_meta`), { seededAt: 1 });
  });
});

describe('building_web_tours drafts', () => {
  it('lets an admin read, list, write and delete a draft', async () => {
    const db = asAdmin().firestore();
    await assertSucceeds(getDoc(doc(db, `${DRAFTS}/w1`)));
    await assertSucceeds(getDocs(collection(db, DRAFTS)));
    await assertSucceeds(setDoc(doc(db, `${DRAFTS}/w2`), draft));
    await assertSucceeds(deleteDoc(doc(db, `${DRAFTS}/w1`)));
  });

  it('denies district staff who are not admins', async () => {
    const db = asStaff().firestore();
    await assertFails(getDoc(doc(db, `${DRAFTS}/w1`)));
    await assertFails(getDocs(collection(db, DRAFTS)));
    await assertFails(setDoc(doc(db, `${DRAFTS}/w2`), draft));
    await assertFails(deleteDoc(doc(db, `${DRAFTS}/w1`)));
  });

  it('denies students, anonymous sessions and signed-out users', async () => {
    for (const ctx of notStaff()) {
      const db = ctx.firestore();
      await assertFails(getDoc(doc(db, `${DRAFTS}/w1`)));
      await assertFails(getDoc(doc(db, `${DRAFTS}/missing`)));
      await assertFails(setDoc(doc(db, `${DRAFTS}/w2`), draft));
    }
  });
});

describe('web tour snapshots', () => {
  it('lets district staff read a web snapshot', async () => {
    await assertSucceeds(getDoc(doc(asStaff().firestore(), `${TOURS}/w1`)));
    await assertSucceeds(getDoc(doc(asAdmin().firestore(), `${TOURS}/w1`)));
  });

  it('lets an admin outside the district read a web snapshot', async () => {
    const db = testEnv
      .authenticatedContext(
        'outside-admin-uid',
        google('outside-admin@example.com')
      )
      .firestore();
    await assertSucceeds(getDoc(doc(db, `${TOURS}/w1`)));
  });

  it('denies a web snapshot to every account that is not district staff, students on the staff domain included', async () => {
    for (const ctx of notStaff()) {
      await assertFails(getDoc(doc(ctx.firestore(), `${TOURS}/w1`)));
    }
  });

  it('keeps a missing doc readable for any teacher and _meta for district staff', async () => {
    const staff = asStaff().firestore();
    await assertSucceeds(getDoc(doc(staff, `${TOURS}/never-published`)));
    await assertSucceeds(getDoc(doc(staff, `${TOURS}/_meta`)));
    const outside = asOutsideTeacher().firestore();
    await assertSucceeds(getDoc(doc(outside, `${TOURS}/never-published`)));
    await assertFails(getDoc(doc(outside, `${TOURS}/_meta`)));
  });

  it('denies a SpartBoard snapshot to a non-district staff account', async () => {
    await assertFails(
      getDoc(doc(asOutsideTeacher().firestore(), `${TOURS}/s1`))
    );
  });

  it('lets district staff list snapshots and denies the list to others', async () => {
    await assertSucceeds(getDocs(collection(asStaff().firestore(), TOURS)));
    await assertSucceeds(getDocs(collection(asAdmin().firestore(), TOURS)));
    await assertFails(
      getDocs(collection(asOutsideTeacher().firestore(), TOURS))
    );
    for (const ctx of notStaff()) {
      await assertFails(getDocs(collection(ctx.firestore(), TOURS)));
    }
  });

  it('lets only admins publish or remove a web snapshot', async () => {
    await assertSucceeds(
      setDoc(doc(asAdmin().firestore(), `${TOURS}/w2`), webSnapshot)
    );
    for (const ctx of [asStaff(), ...notStaff()]) {
      const db = ctx.firestore();
      await assertFails(setDoc(doc(db, `${TOURS}/w3`), webSnapshot));
      await assertFails(
        setDoc(doc(db, `${TOURS}/s1`), { ...boardSnapshot, surface: 'web' })
      );
      await assertFails(deleteDoc(doc(db, `${TOURS}/w1`)));
    }
    await assertSucceeds(deleteDoc(doc(asAdmin().firestore(), `${TOURS}/w1`)));
  });

  it('lets an admin republish any snapshot, surface included', async () => {
    const db = asAdmin().firestore();
    await assertSucceeds(
      setDoc(doc(db, `${TOURS}/w1`), { ...webSnapshot, publishedAt: 2 })
    );
    await assertSucceeds(
      setDoc(doc(db, `${TOURS}/s1`), { ...boardSnapshot, publishedAt: 2 })
    );
    await assertSucceeds(setDoc(doc(db, `${TOURS}/w1`), boardSnapshot));
    await assertSucceeds(
      setDoc(doc(db, `${TOURS}/s1`), { ...boardSnapshot, surface: 'web' })
    );
  });

  it('hides a snapshot with any surface other than spartboard from non-district accounts', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `${TOURS}/odd`), {
        ...boardSnapshot,
        surface: 'other',
      });
    });
    await assertFails(
      getDoc(doc(asOutsideTeacher().firestore(), `${TOURS}/odd`))
    );
    await assertSucceeds(getDoc(doc(asStaff().firestore(), `${TOURS}/odd`)));
  });
});

describe('tour authors', () => {
  const mine = { ...draft, id: 'a1', authorUid: 'author-uid' };

  it('lets an admin manage the list and a person read only their own entry', async () => {
    const admin = asAdmin().firestore();
    await assertSucceeds(getDocs(collection(admin, AUTHORS)));
    await assertSucceeds(
      setDoc(doc(admin, `${AUTHORS}/new@orono.k12.mn.us`), { addedAt: 2 })
    );
    await assertSucceeds(deleteDoc(doc(admin, `${AUTHORS}/${AUTHOR_EMAIL}`)));
    const staff = asStaff().firestore();
    await assertSucceeds(
      getDoc(doc(staff, `${AUTHORS}/teacher@orono.k12.mn.us`))
    );
    await assertFails(getDoc(doc(staff, `${AUTHORS}/new@orono.k12.mn.us`)));
    await assertFails(getDocs(collection(staff, AUTHORS)));
    await assertFails(
      setDoc(doc(staff, `${AUTHORS}/teacher@orono.k12.mn.us`), { addedAt: 3 })
    );
  });

  it('lets an author read, create, edit and delete their own drafts', async () => {
    const db = asAuthor().firestore();
    await assertSucceeds(getDoc(doc(db, `${DRAFTS}/w1`)));
    await assertSucceeds(getDocs(collection(db, DRAFTS)));
    await assertSucceeds(setDoc(doc(db, `${DRAFTS}/a1`), mine));
    await assertSucceeds(
      setDoc(doc(db, `${DRAFTS}/a1`), { ...mine, title: 'Renamed' })
    );
    await assertSucceeds(
      setDoc(doc(db, `${DRAFTS}/w1`), { ...draft, title: 'Shared edit' })
    );
    await assertSucceeds(deleteDoc(doc(db, `${DRAFTS}/a1`)));
  });

  it('keeps the author field honest and tours made by others undeletable', async () => {
    const db = asAuthor().firestore();
    await assertFails(setDoc(doc(db, `${DRAFTS}/a2`), draft));
    await assertFails(
      setDoc(doc(db, `${DRAFTS}/a2`), { ...draft, authorUid: 'admin-uid' })
    );
    await assertFails(
      setDoc(doc(db, `${DRAFTS}/w1`), { ...draft, authorUid: 'author-uid' })
    );
    await assertFails(deleteDoc(doc(db, `${DRAFTS}/w1`)));
    await assertSucceeds(deleteDoc(doc(asAdmin().firestore(), `${DRAFTS}/w1`)));
  });

  it('never lets an author claim a SpartBoard tour’s id for a draft (6L8Vk)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'building_guided_learning/g1'), {
        title: 'Live draft',
      });
    });
    const db = asAuthor().firestore();
    await assertFails(setDoc(doc(db, `${DRAFTS}/s1`), { ...mine, id: 's1' }));
    await assertFails(setDoc(doc(db, `${DRAFTS}/g1`), { ...mine, id: 'g1' }));
    // A web tour's own snapshot doesn't block re-saving its deleted draft.
    await assertSucceeds(
      setDoc(doc(db, `${DRAFTS}/w2`), { ...mine, id: 'w2' })
    );
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), `${DRAFTS}/w1`));
    });
    await assertSucceeds(
      setDoc(doc(db, `${DRAFTS}/w1`), { ...mine, id: 'w1' })
    );
    const admin = asAdmin().firestore();
    await assertSucceeds(
      setDoc(doc(admin, `${DRAFTS}/s1`), { ...draft, id: 's1' })
    );
  });

  it('gives nothing to a listed account that is not active district staff', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      for (const email of [
        STUDENT_GOOGLE_EMAIL,
        INACTIVE_STAFF_EMAIL,
        'teacher@example.com',
      ])
        await setDoc(doc(db, `${AUTHORS}/${email}`), { addedAt: 1 });
    });
    for (const ctx of [
      asStudentGoogle(),
      asInactiveStaff(),
      asOutsideTeacher(),
    ]) {
      const db = ctx.firestore();
      await assertFails(getDoc(doc(db, `${DRAFTS}/w1`)));
      await assertFails(setDoc(doc(db, `${DRAFTS}/a3`), mine));
      await assertFails(setDoc(doc(db, `${TOURS}/w3`), webSnapshot));
    }
  });

  it('never counts a view-as tab as the author', async () => {
    const viewing = testEnv.authenticatedContext('author-uid', {
      ...google(AUTHOR_EMAIL),
      viewAs: { sid: 's1', exp: Date.now() + 60_000, ro: false },
    });
    await assertFails(getDoc(doc(viewing.firestore(), `${DRAFTS}/w1`)));
    await assertFails(setDoc(doc(viewing.firestore(), `${DRAFTS}/a4`), mine));
  });

  it('lets an author publish and republish web tours only, at a draft id', async () => {
    const db = asAuthor().firestore();
    await assertFails(setDoc(doc(db, `${TOURS}/w3`), webSnapshot));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `${DRAFTS}/w3`), {
        ...draft,
        id: 'w3',
      });
    });
    await assertSucceeds(setDoc(doc(db, `${TOURS}/w3`), webSnapshot));
    await assertSucceeds(
      setDoc(doc(db, `${TOURS}/w1`), { ...webSnapshot, publishedAt: 2 })
    );
    await assertFails(setDoc(doc(db, `${TOURS}/w1`), boardSnapshot));
    await assertFails(setDoc(doc(db, `${TOURS}/s2`), boardSnapshot));
    await assertFails(
      setDoc(doc(db, `${TOURS}/s1`), { ...boardSnapshot, publishedAt: 2 })
    );
    await assertFails(
      setDoc(doc(db, `${TOURS}/s1`), { ...boardSnapshot, surface: 'web' })
    );
    await assertFails(deleteDoc(doc(db, `${TOURS}/w1`)));
  });

  it('lets an author read runs and counts of a web tour, not of a SpartBoard tour', async () => {
    const db = asAuthor().firestore();
    await assertSucceeds(getDocs(collection(db, `${TOURS}/w1/runs`)));
    await assertSucceeds(getDoc(doc(db, `${TOURS}/w1/stats/counts`)));
    await assertFails(getDocs(collection(db, `${TOURS}/s1/runs`)));
    await assertFails(getDoc(doc(db, `${TOURS}/s1/stats/counts`)));
    await assertFails(
      getDocs(collection(asStaff().firestore(), `${TOURS}/w1/runs`))
    );
  });

  it('lets an author read FreshService article records and nobody write them', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'freshservice_articles/w1'), {
        articleId: 7,
      });
    });
    const db = asAuthor().firestore();
    await assertSucceeds(getDocs(collection(db, 'freshservice_articles')));
    await assertSucceeds(
      getDocs(collection(asAdmin().firestore(), 'freshservice_articles'))
    );
    await assertFails(
      setDoc(doc(db, 'freshservice_articles/w1'), { articleId: 8 })
    );
    await assertFails(
      setDoc(doc(asAdmin().firestore(), 'freshservice_articles/w1'), {
        articleId: 8,
      })
    );
    await assertFails(
      getDocs(collection(asStaff().firestore(), 'freshservice_articles'))
    );
  });

  it('lets an author turn a public link on as themselves and off for anyone', async () => {
    const link = (confirmedBy: string) => ({
      token: 't',
      kind: 'web',
      confirmedBy,
      confirmedAt: 1,
    });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `${LINKS}/w1`), link(ADMIN_EMAIL));
    });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `${DRAFTS}/a1`), {
        ...mine,
        id: 'a1',
      });
    });
    const db = asAuthor().firestore();
    await assertSucceeds(getDoc(doc(db, `${LINKS}/w1`)));
    await assertSucceeds(setDoc(doc(db, `${LINKS}/a1`), link(AUTHOR_EMAIL)));
    // A new web link record needs a web tour draft at its id, so none lands on a SpartBoard tour's (6L8Vk).
    await assertFails(setDoc(doc(db, `${LINKS}/s2`), link(AUTHOR_EMAIL)));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'building_guided_learning/g1'), {
        title: 'Live draft',
      });
    });
    await assertFails(setDoc(doc(db, `${LINKS}/g1`), link(AUTHOR_EMAIL)));
    // A web draft that collides with a live tour's id (a draft or a non-web snapshot) gets no link record there.
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `${DRAFTS}/g1`), { ...mine, id: 'g1' });
      await setDoc(doc(ctx.firestore(), `${DRAFTS}/s3`), { ...mine, id: 's3' });
      await setDoc(doc(ctx.firestore(), `${TOURS}/s3`), boardSnapshot);
    });
    await assertFails(setDoc(doc(db, `${LINKS}/g1`), link(AUTHOR_EMAIL)));
    await assertFails(setDoc(doc(db, `${LINKS}/s3`), link(AUTHOR_EMAIL)));
    await assertFails(setDoc(doc(db, `${LINKS}/a2`), link(ADMIN_EMAIL)));
    await assertSucceeds(
      setDoc(doc(db, `${LINKS}/w1`), {
        ...link(ADMIN_EMAIL),
        off: { reason: 'admin', at: 2 },
      })
    );
    await assertFails(
      setDoc(doc(db, `${LINKS}/w1`), link('someone@orono.k12.mn.us'))
    );
    await assertFails(deleteDoc(doc(db, `${LINKS}/w1`)));
    // Someone else's link: an author can't switch it back on, move its address or change its kind.
    const off = { reason: 'admin', at: 2 };
    await assertFails(setDoc(doc(db, `${LINKS}/w1`), link(ADMIN_EMAIL)));
    await assertFails(
      setDoc(doc(db, `${LINKS}/w1`), { ...link(ADMIN_EMAIL), off, token: 'x' })
    );
    await assertFails(
      setDoc(doc(db, `${LINKS}/w1`), {
        ...link(ADMIN_EMAIL),
        off,
        kind: 'live',
      })
    );
    // An author never confirms a link for a SpartBoard tour, though they can switch one off.
    await assertFails(
      setDoc(doc(db, `${LINKS}/a3`), { ...link(AUTHOR_EMAIL), kind: 'live' })
    );
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `${LINKS}/s1`), {
        ...link(ADMIN_EMAIL),
        kind: 'live',
      });
    });
    await assertFails(
      setDoc(doc(db, `${LINKS}/s1`), { ...link(AUTHOR_EMAIL), kind: 'live' })
    );
    await assertSucceeds(
      setDoc(doc(db, `${LINKS}/s1`), {
        ...link(ADMIN_EMAIL),
        kind: 'live',
        off,
      })
    );
    // Nor do they take over a SpartBoard tour's record by relabelling it a web tour.
    await assertFails(setDoc(doc(db, `${LINKS}/s1`), link(AUTHOR_EMAIL)));
    await assertSucceeds(
      setDoc(doc(asAdmin().firestore(), `${LINKS}/s1`), {
        ...link(ADMIN_EMAIL),
        kind: 'live',
      })
    );
    const staff = asStaff().firestore();
    await assertFails(getDoc(doc(staff, `${LINKS}/w1`)));
    await assertFails(
      setDoc(doc(staff, `${LINKS}/s9`), link('teacher@orono.k12.mn.us'))
    );
  });

  // The emulator cannot resolve storage's firestore.exists(), so the author test is pinned by source.
  it('pins the storage author test to the same list and staff check', () => {
    const rules = readFileSync(STORAGE_RULES, 'utf8');
    const body =
      /function isTourAuthor\(\) \{([\s\S]*?)\n {4}\}/.exec(rules)?.[1] ?? '';
    expect(body).toContain('isAdmin();');
    // Storage rules allow two Firestore reads: the list check runs before the member lookup, and admin last.
    expect(body.indexOf('tour_authors')).toBeLessThan(
      body.indexOf('isDistrictStaff()')
    );
    expect(body.indexOf('isDistrictStaff()')).toBeLessThan(
      body.indexOf('isAdmin()')
    );
    expect(body).toContain("request.auth.token.get('viewAs', null) == null");
    expect(body).toContain('isDistrictStaff()');
    expect(body).toContain(
      'firestore.exists(/databases/(default)/documents/tour_authors/$(request.auth.token.email.lower()))'
    );
  });
});

describe('web_tour_pictures storage', () => {
  // The emulator cannot resolve storage's firestore.get() member lookup either, so the staff allow is pinned by source.
  it('lets only staff with an active, non-student member doc get a picture', () => {
    const rules = readFileSync(STORAGE_RULES, 'utf8');
    expect(rules).toContain(
      'districtStaffMember(firestore.get(/databases/(default)/documents/organizations/orono/members/$(request.auth.token.email.lower())))'
    );
    expect(rules).toContain(
      "request.auth.token.get('studentRole', false) != true"
    );
    expect(rules).toContain(
      "member.data.get('status', 'active') in ['active', 'invited']"
    );
    expect(rules).toContain("member.data.get('roleId', '') != 'student'");
  });

  it('denies a picture to everyone else', async () => {
    const path = await seedPicture();
    for (const ctx of notStaff()) {
      await assertFails(getBytes(ref(ctx.storage(), path)));
    }
  });

  it('denies the folder list to non-admins', async () => {
    for (const ctx of [asStaff(), asStudentGoogle(), asAnon()]) {
      await assertFails(listAll(ref(ctx.storage(), 'web_tour_pictures/w1')));
    }
  });

  it('denies uploads and deletes to non-admins', async () => {
    const path = await seedPicture();
    for (const ctx of [asStaff(), ...notStaff()]) {
      await assertFails(upload(ctx, picture('w1', 'n.png')));
      await assertFails(deleteObject(ref(ctx.storage(), path)));
    }
  });

  // The emulator cannot resolve storage's firestore.exists() admin lookup, so admin allows are pinned by source.
  it('gives admins list, delete and capped image uploads', () => {
    const rules = readFileSync(STORAGE_RULES, 'utf8');
    const body =
      /match \/web_tour_pictures\/\{setId\}\/\{fileName\} \{([\s\S]*?)\n {4}\}/.exec(
        rules
      )?.[1] ?? '';
    expect(body).toContain(
      'allow get: if (fileInMyDistrict() && ownDistrictStaff() && viewAsReadOk()) || isAdmin();'
    );
    expect(body).toContain('allow list, delete: if isTourAuthor();');
    expect(body).toContain(
      'allow create: if uploadStampOk() && isTourAuthor() &&'
    );
    expect(body).not.toContain('update');
    expect(body).toContain('request.resource.size <= 5 * 1024 * 1024');
    expect(body).toContain("contentType.matches('image/(png|jpeg|webp)')");
  });
});
