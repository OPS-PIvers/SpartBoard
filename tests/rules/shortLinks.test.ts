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
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const ADMIN_EMAIL = 'boss@example.com';
const ADMIN_UID = 'admin-1';
const TEACHER_UID = 'teacher-1';
const OTHER_TEACHER_UID = 'teacher-2';
const STUDENT_UID = 'student-1';
const ANON_UID = 'anon-1';
const CODE = 'abc123';
const LINK_PATH = `short_links/${CODE}`;
const GALLERY_URL =
  'https://spartboard.web.app/activity-wall/gallery/share-xyz';

let testEnv: RulesTestEnvironment;

const asAdmin = () =>
  testEnv
    .authenticatedContext(ADMIN_UID, {
      email: ADMIN_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asTeacher = (uid = TEACHER_UID) =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@example.com`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asStudent = () =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
      studentRole: true,
      classIds: ['class-1'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asAnonymous = () =>
  testEnv
    .authenticatedContext(ANON_UID, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const asNobody = () => testEnv.unauthenticatedContext().firestore();

const shortLink = (overrides: Record<string, unknown> = {}) => ({
  code: CODE,
  destination: GALLERY_URL,
  createdBy: TEACHER_UID,
  createdByEmail: `${TEACHER_UID}@example.com`,
  createdAt: 1_700_000,
  clicks: 0,
  ...overrides,
});

const seedLink = (data: Record<string, unknown> = shortLink({ clicks: 4 })) =>
  testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), LINK_PATH), data);
  });

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `admins/${ADMIN_EMAIL}`), {});
  });
});

describe('short_links get and list', () => {
  beforeEach(() => seedLink());

  it('lets anyone resolve a code, signed in or not', async () => {
    await assertSucceeds(getDoc(doc(asNobody(), LINK_PATH)));
    await assertSucceeds(getDoc(doc(asAnonymous(), LINK_PATH)));
    await assertSucceeds(getDoc(doc(asStudent(), LINK_PATH)));
    await assertSucceeds(getDoc(doc(asTeacher(), LINK_PATH)));
  });

  it('lets only admins list the codes', async () => {
    await assertSucceeds(getDocs(collection(asAdmin(), 'short_links')));
    await assertFails(getDocs(collection(asTeacher(), 'short_links')));
    await assertFails(getDocs(collection(asAnonymous(), 'short_links')));
    await assertFails(getDocs(collection(asNobody(), 'short_links')));
  });
});

describe('short_links create', () => {
  it('lets an admin mint a link to any destination', async () => {
    await assertSucceeds(
      setDoc(
        doc(asAdmin(), LINK_PATH),
        shortLink({
          destination: 'https://example.com/anything',
          createdBy: ADMIN_UID,
        })
      )
    );
  });

  it('lets a teacher mint a gallery link stamped with their own uid', async () => {
    await assertSucceeds(setDoc(doc(asTeacher(), LINK_PATH), shortLink()));
  });

  it('refuses a teacher link to another URL', async () => {
    await assertFails(
      setDoc(
        doc(asTeacher(), LINK_PATH),
        shortLink({ destination: 'https://spartboard.web.app/admin' })
      )
    );
    await assertFails(
      setDoc(
        doc(asTeacher(), LINK_PATH),
        shortLink({ destination: `${GALLERY_URL}?next=https://evil.com` })
      )
    );
  });

  it('refuses a look-alike host and plain http', async () => {
    await assertFails(
      setDoc(
        doc(asTeacher(), LINK_PATH),
        shortLink({
          destination:
            'https://spartboard.web.app.evil.com/activity-wall/gallery/share-xyz',
        })
      )
    );
    await assertFails(
      setDoc(
        doc(asTeacher(), LINK_PATH),
        shortLink({ destination: GALLERY_URL.replace('https:', 'http:') })
      )
    );
  });

  it('lets a teacher mint a preview-channel gallery link', async () => {
    await assertSucceeds(
      setDoc(
        doc(asTeacher(), LINK_PATH),
        shortLink({
          destination:
            'https://spartboard--dev-paul-1a2b3c4d.web.app/activity-wall/gallery/share-xyz',
        })
      )
    );
  });

  it('refuses a teacher link stamped with another uid', async () => {
    await assertFails(
      setDoc(
        doc(asTeacher(), LINK_PATH),
        shortLink({ createdBy: OTHER_TEACHER_UID })
      )
    );
  });

  it('refuses a teacher link with no createdBy', async () => {
    const { createdBy: _createdBy, ...rest } = shortLink();
    await assertFails(setDoc(doc(asTeacher(), LINK_PATH), rest));
  });

  it('refuses a student SSO account', async () => {
    await assertFails(
      setDoc(doc(asStudent(), LINK_PATH), shortLink({ createdBy: STUDENT_UID }))
    );
  });

  it('refuses an anonymous user', async () => {
    await assertFails(
      setDoc(doc(asAnonymous(), LINK_PATH), shortLink({ createdBy: ANON_UID }))
    );
  });

  it('refuses a signed-out caller', async () => {
    await assertFails(setDoc(doc(asNobody(), LINK_PATH), shortLink()));
  });
});

describe('short_links create by a tour author', () => {
  const AUTHOR_UID = 'author-1';
  const AUTHOR_EMAIL = 'author@orono.k12.mn.us';
  const STAFF_EMAIL = 'staff@orono.k12.mn.us';
  const TOUR_URL = 'https://spartboard.web.app/tour/Set_1-a';

  const asStaff = (email: string, claims: Record<string, unknown> = {}) =>
    testEnv
      .authenticatedContext(AUTHOR_UID, {
        email,
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
        ...claims,
      })
      .firestore();

  const tourLink = (overrides: Record<string, unknown> = {}) =>
    shortLink({
      destination: TOUR_URL,
      createdBy: AUTHOR_UID,
      createdByEmail: AUTHOR_EMAIL,
      ...overrides,
    });

  const seedMember = (email: string, status = 'active') =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), `organizations/orono/members/${email}`),
        { email, orgId: 'orono', roleId: 'teacher', status }
      );
    });

  beforeEach(async () => {
    await seedMember(AUTHOR_EMAIL);
    await seedMember(STAFF_EMAIL);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `tour_authors/${AUTHOR_EMAIL}`), {
        addedBy: ADMIN_EMAIL,
        addedAt: 1,
      });
    });
  });

  it('lets an author mint a link to a tour page', async () => {
    await assertSucceeds(
      setDoc(doc(asStaff(AUTHOR_EMAIL), LINK_PATH), tourLink())
    );
  });

  it('still lets an author mint a gallery link', async () => {
    await assertSucceeds(
      setDoc(
        doc(asStaff(AUTHOR_EMAIL), LINK_PATH),
        tourLink({ destination: GALLERY_URL })
      )
    );
  });

  it.each([
    'https://spartboard.web.app/admin',
    'https://spartboard.web.app/tour/',
    'https://spartboard.web.app/tour/set-1/edit',
    'https://spartboard.web.app/tour/gallery/set-1',
    'https://spartboard.web.app/activity-wall/tour/set-1',
    'https://spartboard.web.app/r/tour/set-1',
    `${TOUR_URL}?next=https://evil.com`,
    `${TOUR_URL}#x`,
    `${TOUR_URL}\nhttps://evil.com`,
    `https://evil.com/?u=${TOUR_URL}`,
    'https://evil.com/tour/set-1',
    'https://spartboard.web.app.evil.com/tour/set-1',
    'https://spartboard.web.app@evil.com/tour/set-1',
    'https://spartboardxweb.app/tour/set-1',
    'http://spartboard.web.app/tour/set-1',
  ])('refuses an author link to %j', async (destination) => {
    await assertFails(
      setDoc(doc(asStaff(AUTHOR_EMAIL), LINK_PATH), tourLink({ destination }))
    );
  });

  it('refuses an author link stamped with another uid', async () => {
    await assertFails(
      setDoc(
        doc(asStaff(AUTHOR_EMAIL), LINK_PATH),
        tourLink({ createdBy: OTHER_TEACHER_UID })
      )
    );
  });

  it('refuses a tour link from staff who are not on the author list', async () => {
    await assertFails(setDoc(doc(asStaff(STAFF_EMAIL), LINK_PATH), tourLink()));
  });

  it('refuses a deactivated author, a student token and a view-as tab', async () => {
    await assertFails(
      setDoc(
        doc(asStaff(AUTHOR_EMAIL, { studentRole: true }), LINK_PATH),
        tourLink()
      )
    );
    await assertFails(
      setDoc(
        doc(
          asStaff(AUTHOR_EMAIL, {
            viewAs: { by: ADMIN_EMAIL, sid: 's1', exp: Date.now() + 600_000 },
          }),
          LINK_PATH
        ),
        tourLink()
      )
    );
    await seedMember(AUTHOR_EMAIL, 'inactive');
    await assertFails(
      setDoc(doc(asStaff(AUTHOR_EMAIL), LINK_PATH), tourLink())
    );
  });

  it('refuses an author editing, retargeting or deleting a link', async () => {
    await seedLink(tourLink());
    const ref = doc(asStaff(AUTHOR_EMAIL), LINK_PATH);
    await assertFails(setDoc(ref, tourLink({ label: 'New' })));
    await assertFails(updateDoc(ref, { destination: `${TOUR_URL}2` }));
    await assertFails(deleteDoc(ref));
  });
});

describe('short_links click counter', () => {
  beforeEach(() => seedLink());

  it('lets anyone bump clicks by exactly 1 with a current lastClickedAt', async () => {
    await assertSucceeds(
      updateDoc(doc(asAnonymous(), LINK_PATH), {
        clicks: 5,
        lastClickedAt: Date.now(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(asNobody(), LINK_PATH), {
        clicks: 6,
        lastClickedAt: Date.now(),
      })
    );
  });

  it('counts a first click on a link with no clicks field', async () => {
    const { clicks: _clicks, ...noClicks } = shortLink();
    await seedLink(noClicks);
    await assertSucceeds(
      updateDoc(doc(asAnonymous(), LINK_PATH), {
        clicks: 1,
        lastClickedAt: Date.now(),
      })
    );
  });

  it('refuses a bump of 2', async () => {
    await assertFails(
      updateDoc(doc(asAnonymous(), LINK_PATH), {
        clicks: 6,
        lastClickedAt: Date.now(),
      })
    );
  });

  it('refuses a reset or a decrement', async () => {
    await assertFails(
      updateDoc(doc(asAnonymous(), LINK_PATH), {
        clicks: 0,
        lastClickedAt: Date.now(),
      })
    );
    await assertFails(
      updateDoc(doc(asAnonymous(), LINK_PATH), {
        clicks: 3,
        lastClickedAt: Date.now(),
      })
    );
  });

  it('refuses a bump without lastClickedAt', async () => {
    await assertFails(updateDoc(doc(asAnonymous(), LINK_PATH), { clicks: 5 }));
  });

  it('refuses a lastClickedAt outside the five-minute window', async () => {
    await assertFails(
      updateDoc(doc(asAnonymous(), LINK_PATH), {
        clicks: 5,
        lastClickedAt: Date.now() + 10 * 60_000,
      })
    );
    await assertFails(
      updateDoc(doc(asAnonymous(), LINK_PATH), {
        clicks: 5,
        lastClickedAt: Date.now() - 10 * 60_000,
      })
    );
  });

  it('refuses a non-integer lastClickedAt', async () => {
    await assertFails(
      updateDoc(doc(asAnonymous(), LINK_PATH), {
        clicks: 5,
        lastClickedAt: String(Date.now()),
      })
    );
  });

  it('refuses any other field alongside a valid bump', async () => {
    await assertFails(
      updateDoc(doc(asAnonymous(), LINK_PATH), {
        clicks: 5,
        lastClickedAt: Date.now(),
        destination: 'https://evil.example.com/phish',
      })
    );
    await assertFails(
      updateDoc(doc(asTeacher(), LINK_PATH), {
        clicks: 5,
        lastClickedAt: Date.now(),
        createdBy: OTHER_TEACHER_UID,
      })
    );
  });

  it('refuses the link owner editing the destination', async () => {
    await assertFails(
      updateDoc(doc(asTeacher(), LINK_PATH), {
        destination: `${GALLERY_URL}-2`,
      })
    );
  });

  it('lets an admin edit any field', async () => {
    await assertSucceeds(
      updateDoc(doc(asAdmin(), LINK_PATH), {
        destination: 'https://example.com/new',
        clicks: 0,
      })
    );
  });
});

describe('short_links delete', () => {
  beforeEach(() => seedLink());

  it('lets only admins delete a link', async () => {
    await assertFails(deleteDoc(doc(asTeacher(), LINK_PATH)));
    await assertFails(deleteDoc(doc(asAnonymous(), LINK_PATH)));
    await assertFails(deleteDoc(doc(asNobody(), LINK_PATH)));
    await assertSucceeds(deleteDoc(doc(asAdmin(), LINK_PATH)));
  });
});
