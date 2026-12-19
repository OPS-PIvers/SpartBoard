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
  updateDoc,
  deleteField,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  collection,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-activity-wall-submissions';
const TEACHER_UID = 'teacher-uid';
const ACTIVITY_ID = 'activity-123';
const SESSION_ID = `${TEACHER_UID}_${ACTIVITY_ID}`;
const STUDENT_UID = 'student-uid';
const OTHER_STUDENT_UID = 'other-student-uid';
const ANON_UID = 'anon-uid';
const NON_STUDENT_UID = 'non-student-uid';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@example.com',
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asStudent = (uid = STUDENT_UID) =>
  testEnv
    .authenticatedContext(uid, {
      studentRole: true,
      classIds: ['class-1'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asSignedInNonStudent = (uid = NON_STUDENT_UID) =>
  testEnv
    .authenticatedContext(uid, {
      email: 'someone@example.com',
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asAnonymous = () =>
  testEnv
    .authenticatedContext(ANON_UID, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const legacySession = (overrides: Record<string, unknown> = {}) => ({
  id: SESSION_ID,
  activityId: ACTIVITY_ID,
  teacherUid: TEACHER_UID,
  title: 'Are we there yet?',
  prompt: 'Share where you are.',
  mode: 'text',
  moderationEnabled: false,
  identificationMode: 'anonymous',
  updatedAt: 1_000_000,
  ...overrides,
});

const padletSession = (overrides: Record<string, unknown> = {}) => ({
  ...legacySession(),
  layout: 'wall',
  allowedTypes: { photo: true, link: false, file: false, video: false },
  appearance: { kind: 'gradient', value: 'bg-gradient-to-br' },
  allowGuests: false,
  showNames: true,
  maxPostsPerStudent: 0,
  allowStudentEdit: false,
  allowStudentDelete: false,
  acceptingResponses: true,
  driveVisibility: 'domain',
  ...overrides,
});

const seedSession = async (data: Record<string, unknown>) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(
      doc(ctx.firestore(), `activity_wall_sessions/${SESSION_ID}`),
      data
    );
  });
};

const seedSubmission = async (
  submissionId: string,
  data: Record<string, unknown>
) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(
      doc(
        ctx.firestore(),
        `activity_wall_sessions/${SESSION_ID}/submissions/${submissionId}`
      ),
      data
    );
  });
};

const submissionPath = (submissionId: string) =>
  `activity_wall_sessions/${SESSION_ID}/submissions/${submissionId}`;

const newSubmission = (overrides: Record<string, unknown> = {}) => ({
  id: 'sub-1',
  activityId: ACTIVITY_ID,
  content: 'Hello wall',
  submittedAt: Date.now(),
  status: 'approved',
  type: 'text',
  authorUid: STUDENT_UID,
  isGuest: false,
  participantLabel: 'Sam',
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
});

describe('activity wall submissions — legacy compatibility', () => {
  it('legacy-shaped create on a legacy session still passes', async () => {
    await seedSession(legacySession());
    await assertSucceeds(
      setDoc(doc(asAnonymous(), submissionPath('legacy-1')), {
        id: 'legacy-1',
        activityId: ACTIVITY_ID,
        content: 'no type, no authorUid',
        submittedAt: Date.now(),
        status: 'approved',
        participantLabel: 'Guest',
      })
    );
  });

  it('legacy session ignores the new guest gate', async () => {
    await seedSession(legacySession({ allowGuests: false }));
    await assertSucceeds(
      setDoc(doc(asAnonymous(), submissionPath('legacy-2')), {
        id: 'legacy-2',
        content: 'still fine',
        submittedAt: Date.now(),
        status: 'approved',
      })
    );
  });

  it('legacy create with a foreign authorUid is denied', async () => {
    await seedSession(legacySession());
    await assertFails(
      setDoc(doc(asStudent(), submissionPath('legacy-foreign')), {
        id: 'legacy-foreign',
        content: 'not mine',
        submittedAt: Date.now(),
        status: 'approved',
        authorUid: OTHER_STUDENT_UID,
      })
    );
  });

  it('legacy create without authorUid is still allowed', async () => {
    await seedSession(legacySession());
    await assertSucceeds(
      setDoc(doc(asStudent(), submissionPath('legacy-no-author')), {
        id: 'legacy-no-author',
        content: 'no authorUid at all',
        submittedAt: Date.now(),
        status: 'approved',
      })
    );
  });

  it('legacy-session photo create with its own storage path still passes', async () => {
    await seedSession(legacySession());
    await assertSucceeds(
      setDoc(doc(asAnonymous(), submissionPath('legacy-3')), {
        id: 'legacy-3',
        content: 'https://example.com/photo.jpg',
        submittedAt: Date.now(),
        status: 'approved',
        storagePath: `activity_wall_media/${SESSION_ID}/legacy-3/photo.jpg`,
        archiveStatus: 'firebase',
      })
    );
  });
});

describe('activity wall submissions — padlet create gating', () => {
  it('student can post a text submission on an open wall', async () => {
    await seedSession(padletSession());
    await assertSucceeds(
      setDoc(doc(asStudent(), submissionPath('sub-1')), newSubmission())
    );
  });

  it('create denied when authorUid does not match the caller', async () => {
    await seedSession(padletSession());
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ authorUid: OTHER_STUDENT_UID })
      )
    );
  });

  it('create denied when authorUid is missing on a padlet session', async () => {
    await seedSession(padletSession());
    const { authorUid: _omit, ...withoutAuthor } = newSubmission();
    void _omit;
    await assertFails(
      setDoc(doc(asStudent(), submissionPath('sub-1')), withoutAuthor)
    );
  });

  it('create denied when the wall is closed', async () => {
    await seedSession(padletSession({ acceptingResponses: false }));
    await assertFails(
      setDoc(doc(asStudent(), submissionPath('sub-1')), newSubmission())
    );
  });

  it('anonymous guest denied when allowGuests is false', async () => {
    await seedSession(padletSession({ allowGuests: false }));
    await assertFails(
      setDoc(
        doc(asAnonymous(), submissionPath('sub-1')),
        newSubmission({ authorUid: ANON_UID, isGuest: true })
      )
    );
  });

  it('anonymous guest allowed when allowGuests is true', async () => {
    await seedSession(padletSession({ allowGuests: true }));
    await assertSucceeds(
      setDoc(
        doc(asAnonymous(), submissionPath('sub-1')),
        newSubmission({ authorUid: ANON_UID, isGuest: true })
      )
    );
  });

  it('signed-in student is unaffected by allowGuests: false', async () => {
    await seedSession(padletSession({ allowGuests: false }));
    await assertSucceeds(
      setDoc(doc(asStudent(), submissionPath('sub-1')), newSubmission())
    );
  });
});

describe('activity wall submissions — type gating', () => {
  it('allows a photo when the photo type is enabled', async () => {
    await seedSession(padletSession());
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({
          type: 'photo',
          content: `activity_wall_media/${SESSION_ID}/sub-1/c.jpg`,
          storagePath: `activity_wall_media/${SESSION_ID}/sub-1/c.jpg`,
          archiveStatus: 'firebase',
          fileName: 'c.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 1234,
        })
      )
    );
  });

  it('denies a link when the link type is disabled', async () => {
    await seedSession(padletSession());
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ type: 'link', content: 'https://example.com' })
      )
    );
  });

  it('denies an unknown type', async () => {
    await seedSession(padletSession());
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ type: 'sticker' })
      )
    );
  });

  it('denies a word submission outside the wordcloud layout', async () => {
    await seedSession(padletSession());
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ type: 'word', content: 'curious' })
      )
    );
  });

  it('denies a text submission on a wordcloud wall', async () => {
    await seedSession(padletSession({ layout: 'wordcloud' }));
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ type: 'text' })
      )
    );
  });

  it('allows a word submission on a wordcloud wall', async () => {
    await seedSession(padletSession({ layout: 'wordcloud' }));
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ type: 'word', content: 'curious' })
      )
    );
  });
});

describe('activity wall submissions — grouped field type checks', () => {
  it('allows well-typed placement, map and media fields', async () => {
    await seedSession(padletSession());
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({
          order: 1,
          sectionId: 'sec-1',
          label: 'L'.repeat(200),
          lat: 44.9,
          lng: -93.5,
          sizeBytes: 10,
          editedAt: 1_700_001,
        })
      )
    );
  });

  it.each([
    ['sizeBytes as a string', { sizeBytes: '10' }],
    ['label at 201 characters', { label: 'L'.repeat(201) }],
    ['lat as a string', { lat: '44.9', lng: -93.5 }],
    ['lng alone as a string', { lng: 'west' }],
    ['editedAt as a non-int', { editedAt: 1.5 }],
    ['order as a string', { order: '1' }],
    ['sectionId as a number', { sectionId: 7 }],
    ['fileName at 201 characters', { fileName: 'f'.repeat(201) }],
  ])('denies %s', async (_name, extra) => {
    await seedSession(padletSession());
    await assertFails(
      setDoc(doc(asStudent(), submissionPath('sub-1')), newSubmission(extra))
    );
  });
});

describe('activity wall submissions — text toggle', () => {
  const textOff = {
    text: false,
    photo: true,
    link: false,
    file: false,
    video: false,
  };

  it('denies a text post when the wall turned text off', async () => {
    await seedSession(padletSession({ allowedTypes: textOff }));
    await assertFails(
      setDoc(doc(asStudent(), submissionPath('sub-1')), newSubmission())
    );
  });

  it('still allows a media post when text is off', async () => {
    await seedSession(padletSession({ allowedTypes: textOff }));
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({
          type: 'photo',
          content: `activity_wall_media/${SESSION_ID}/sub-1/c.jpg`,
          storagePath: `activity_wall_media/${SESSION_ID}/sub-1/c.jpg`,
          archiveStatus: 'firebase',
          fileName: 'c.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 1234,
        })
      )
    );
  });

  it('allows a text post when text is explicitly on', async () => {
    await seedSession(
      padletSession({ allowedTypes: { ...textOff, text: true } })
    );
    await assertSucceeds(
      setDoc(doc(asStudent(), submissionPath('sub-1')), newSubmission())
    );
  });

  it('still lets the owner teacher post text when text is off', async () => {
    await seedSession(padletSession({ allowedTypes: textOff }));
    await assertSucceeds(
      setDoc(
        doc(asTeacher(), submissionPath('teacher-1')),
        newSubmission({
          id: 'teacher-1',
          authorUid: TEACHER_UID,
          authorRole: 'teacher',
        })
      )
    );
  });

  it('refuses a teacher post from a deactivated owner', async () => {
    await seedSession(padletSession());
    const db = testEnv
      .authenticatedContext(TEACHER_UID, {
        email: 'teacher@example.com',
        deactivated: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
    await assertFails(
      setDoc(
        doc(db, submissionPath('teacher-2')),
        newSubmission({
          id: 'teacher-2',
          authorUid: TEACHER_UID,
          authorRole: 'teacher',
        })
      )
    );
  });

  it('keeps earlier text posts readable after text is turned off', async () => {
    await seedSession(
      padletSession({ allowedTypes: textOff, studentsCanSeePosts: false })
    );
    await seedSubmission('sub-1', newSubmission());
    await assertSucceeds(getDoc(doc(asTeacher(), submissionPath('sub-1'))));
    await assertSucceeds(getDoc(doc(asStudent(), submissionPath('sub-1'))));
    await assertFails(
      getDoc(doc(asStudent(OTHER_STUDENT_UID), submissionPath('sub-1')))
    );
  });
});

describe('activity wall submissions — per-student cap', () => {
  beforeEach(async () => {
    await seedSession(padletSession({ maxPostsPerStudent: 3 }));
  });

  it('allows slot 0', async () => {
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath(`${STUDENT_UID}__0`)),
        newSubmission({ id: `${STUDENT_UID}__0` })
      )
    );
  });

  it('allows the last slot under the cap', async () => {
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath(`${STUDENT_UID}__2`)),
        newSubmission({ id: `${STUDENT_UID}__2` })
      )
    );
  });

  it('denies a slot at the cap', async () => {
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath(`${STUDENT_UID}__3`)),
        newSubmission({ id: `${STUDENT_UID}__3` })
      )
    );
  });

  it('denies a zero-padded slot 0 (leading-zero cap bypass)', async () => {
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath(`${STUDENT_UID}__00`)),
        newSubmission({ id: `${STUDENT_UID}__00` })
      )
    );
  });

  it('denies a zero-padded slot 1 (leading-zero cap bypass)', async () => {
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath(`${STUDENT_UID}__01`)),
        newSubmission({ id: `${STUDENT_UID}__01` })
      )
    );
  });

  it('denies a random doc id when a cap is set', async () => {
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('random-id')),
        newSubmission({ id: 'random-id' })
      )
    );
  });

  it("denies writing into another student's slot", async () => {
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath(`${OTHER_STUDENT_UID}__0`)),
        newSubmission({ id: `${OTHER_STUDENT_UID}__0` })
      )
    );
  });

  it('allows a random doc id when the cap is unlimited', async () => {
    await seedSession(padletSession({ maxPostsPerStudent: 0 }));
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath('random-id')),
        newSubmission({ id: 'random-id' })
      )
    );
  });
});

describe('activity wall submissions — student edit and delete toggles', () => {
  const existing = (overrides: Record<string, unknown> = {}) =>
    newSubmission({
      id: 'sub-1',
      authorUid: STUDENT_UID,
      status: 'approved',
      ...overrides,
    });

  it('author can edit when allowStudentEdit is true', async () => {
    await seedSession(padletSession({ allowStudentEdit: true }));
    await seedSubmission('sub-1', existing());
    await assertSucceeds(
      updateDoc(doc(asStudent(), submissionPath('sub-1')), {
        content: 'edited',
        editedAt: 1_800_000,
      })
    );
  });

  it('author cannot edit when allowStudentEdit is false', async () => {
    await seedSession(padletSession({ allowStudentEdit: false }));
    await seedSubmission('sub-1', existing());
    await assertFails(
      updateDoc(doc(asStudent(), submissionPath('sub-1')), {
        content: 'edited',
      })
    );
  });

  it('author cannot edit once the wall is closed', async () => {
    await seedSession(
      padletSession({ allowStudentEdit: true, acceptingResponses: false })
    );
    await seedSubmission('sub-1', existing());
    await assertFails(
      updateDoc(doc(asStudent(), submissionPath('sub-1')), {
        content: 'edited',
      })
    );
  });

  it('author cannot flip status past the moderation queue', async () => {
    await seedSession(
      padletSession({ allowStudentEdit: true, moderationEnabled: true })
    );
    await seedSubmission('sub-1', existing({ status: 'pending' }));
    await assertFails(
      updateDoc(doc(asStudent(), submissionPath('sub-1')), {
        status: 'approved',
      })
    );
  });

  it('a non-author student cannot edit', async () => {
    await seedSession(padletSession({ allowStudentEdit: true }));
    await seedSubmission('sub-1', existing());
    await assertFails(
      updateDoc(doc(asStudent(OTHER_STUDENT_UID), submissionPath('sub-1')), {
        content: 'edited',
      })
    );
  });

  it('author cannot archive their own post', async () => {
    await seedSession(padletSession({ allowStudentEdit: true }));
    await seedSubmission('sub-1', existing({ archiveStatus: 'firebase' }));
    await assertFails(
      updateDoc(doc(asStudent(), submissionPath('sub-1')), {
        archiveStatus: 'archived',
      })
    );
  });

  it('author cannot swap media on a self-edit, even to a valid storagePath', async () => {
    await seedSession(padletSession({ allowStudentEdit: true }));
    await seedSubmission('sub-1', existing({ archiveStatus: 'firebase' }));
    await assertFails(
      updateDoc(doc(asStudent(), submissionPath('sub-1')), {
        archiveStatus: 'firebase',
        storagePath: `activity_wall_media/${SESSION_ID}/sub-1/photo.jpg`,
        fileName: 'photo.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 1234,
      })
    );
  });

  it('author cannot point storagePath at another submission', async () => {
    await seedSession(padletSession({ allowStudentEdit: true }));
    await seedSubmission('sub-1', existing({ archiveStatus: 'firebase' }));
    await assertFails(
      updateDoc(doc(asStudent(), submissionPath('sub-1')), {
        storagePath: `activity_wall_media/${SESSION_ID}/sub-other/photo.jpg`,
      })
    );
  });

  describe('link preview on a self-edit', () => {
    const linkPost = () =>
      existing({
        type: 'link',
        content: 'https://trusted.example/',
        linkPreview: { title: 'Trusted', domain: 'trusted.example' },
      });

    it('author can change the URL when the old preview is dropped', async () => {
      await seedSession(padletSession({ allowStudentEdit: true }));
      await seedSubmission('sub-1', linkPost());
      await assertSucceeds(
        updateDoc(doc(asStudent(), submissionPath('sub-1')), {
          content: 'https://other.example/',
          linkPreview: deleteField(),
          editedAt: 1_800_000,
        })
      );
    });

    it('author cannot change the URL and keep the old preview', async () => {
      await seedSession(padletSession({ allowStudentEdit: true }));
      await seedSubmission('sub-1', linkPost());
      await assertFails(
        updateDoc(doc(asStudent(), submissionPath('sub-1')), {
          content: 'https://evil.example/',
          editedAt: 1_800_000,
        })
      );
    });

    it('author cannot write a new preview', async () => {
      await seedSession(padletSession({ allowStudentEdit: true }));
      await seedSubmission('sub-1', linkPost());
      await assertFails(
        updateDoc(doc(asStudent(), submissionPath('sub-1')), {
          content: 'https://evil.example/',
          linkPreview: { title: 'Trusted', domain: 'trusted.example' },
        })
      );
      await assertFails(
        updateDoc(doc(asStudent(), submissionPath('sub-1')), {
          linkPreview: { title: 'Spoofed', domain: 'trusted.example' },
        })
      );
    });

    it('author can still edit only the title and keep the preview', async () => {
      await seedSession(padletSession({ allowStudentEdit: true }));
      await seedSubmission('sub-1', linkPost());
      await assertSucceeds(
        updateDoc(doc(asStudent(), submissionPath('sub-1')), {
          title: 'My source',
          editedAt: 1_800_000,
        })
      );
    });
  });

  it('author can delete when allowStudentDelete is true', async () => {
    await seedSession(padletSession({ allowStudentDelete: true }));
    await seedSubmission('sub-1', existing());
    await assertSucceeds(deleteDoc(doc(asStudent(), submissionPath('sub-1'))));
  });

  it('author cannot delete when allowStudentDelete is false', async () => {
    await seedSession(padletSession({ allowStudentDelete: false }));
    await seedSubmission('sub-1', existing());
    await assertFails(deleteDoc(doc(asStudent(), submissionPath('sub-1'))));
  });

  it('teacher can always delete', async () => {
    await seedSession(padletSession());
    await seedSubmission('sub-1', existing());
    await assertSucceeds(deleteDoc(doc(asTeacher(), submissionPath('sub-1'))));
  });
});

describe('activity wall submissions — owner update whitelist', () => {
  beforeEach(async () => {
    await seedSession(padletSession({ moderationEnabled: true }));
    await seedSubmission(
      'sub-1',
      newSubmission({ id: 'sub-1', status: 'pending' })
    );
  });

  it('teacher can approve a pending submission', async () => {
    await assertSucceeds(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), {
        status: 'approved',
      })
    );
  });

  it('teacher can pin and reorder a submission', async () => {
    await assertSucceeds(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), {
        pinned: true,
        order: 1.5,
        sectionId: 'col-2',
        cellKey: 'row-1|col-2',
      })
    );
  });

  it('teacher never writes the archive bookkeeping', async () => {
    for (const [field, value] of [
      ['archivedAt', 1_800_100],
      ['lastAttemptAt', 1_800_050],
      ['storageCleanupPending', true],
      ['archiveError', 'needs-consent'],
      ['archiveStatus', 'archived'],
      ['archiveStartedAt', 1_800_000],
      ['attemptCount', 2],
      ['drivePermission', 'domain'],
      ['driveFileId', 'file-abc'],
      ['driveUrl', 'https://drive.google.com/file/d/file-abc/view'],
    ] as const) {
      await assertFails(
        updateDoc(doc(asTeacher(), submissionPath('sub-1')), { [field]: value })
      );
    }
    await assertSucceeds(getDoc(doc(asTeacher(), submissionPath('sub-1'))));
  });

  it('teacher cannot mark a submission lost', async () => {
    await assertFails(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), {
        archiveStatus: 'lost',
      })
    );
  });

  it('teacher cannot smuggle an unknown field', async () => {
    await assertFails(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), {
        adminBackdoor: true,
      })
    );
  });
});

describe('activity wall submissions — storagePath stays inside its own submission', () => {
  const OTHER_TEACHER_UID = 'other-teacher-uid';
  const ADMIN_EMAIL = 'admin@example.com';
  const own = (sub = 'sub-1') =>
    `activity_wall_media/${SESSION_ID}/${sub}/photo.jpg`;
  const foreignPaths = [
    'quiz_response_media/other-teacher/quiz-1/answer.webm',
    `activity_wall_media/${OTHER_TEACHER_UID}_wall/sub-1/photo.jpg`,
    `activity_wall_media/${SESSION_ID}/sub-other/photo.jpg`,
    `activity_wall_media/${SESSION_ID}/sub-1`,
    `activity_wall_media/${SESSION_ID}/sub-1/`,
    `activity_wall_media/${SESSION_ID}/sub-1/photo.jpg/`,
    `activity_wall_media/${SESSION_ID}/sub-1/photo.jpg//`,
    `activity_wall_media/${SESSION_ID}/sub-1/nested/photo.jpg`,
    `activity_wall_photos/${SESSION_ID}/sub-1`,
    `activity_wall_media/${TEACHER_UID}_.*/sub-1/photo.jpg`,
  ];
  const photo = (sub: string, path: string, authorUid = STUDENT_UID) =>
    newSubmission({
      id: sub,
      type: 'photo',
      content: path,
      storagePath: path,
      archiveStatus: 'firebase',
      authorUid,
    });
  const asOtherTeacher = () =>
    testEnv
      .authenticatedContext(OTHER_TEACHER_UID, {
        email: 'other-teacher@example.com',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
  const asAdmin = () =>
    testEnv
      .authenticatedContext('admin-uid', {
        email: ADMIN_EMAIL,
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
  const seedAdmin = () =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `admins/${ADMIN_EMAIL}`), {
        email: ADMIN_EMAIL,
      });
    });

  it.each(foreignPaths)('student create with %s is denied', async (path) => {
    await seedSession(padletSession());
    await assertFails(
      setDoc(doc(asStudent(), submissionPath('sub-1')), photo('sub-1', path))
    );
  });

  it('student create with its own path is allowed', async () => {
    await seedSession(padletSession());
    await assertSucceeds(
      setDoc(doc(asStudent(), submissionPath('sub-1')), photo('sub-1', own()))
    );
  });

  it('anonymous guest create with a foreign path is denied, own path allowed', async () => {
    await seedSession(padletSession({ allowGuests: true }));
    await assertFails(
      setDoc(
        doc(asAnonymous(), submissionPath('sub-1')),
        photo('sub-1', foreignPaths[0], ANON_UID)
      )
    );
    await assertSucceeds(
      setDoc(
        doc(asAnonymous(), submissionPath('sub-1')),
        photo('sub-1', own(), ANON_UID)
      )
    );
  });

  it('legacy-session create with a foreign path is denied', async () => {
    await seedSession(legacySession());
    await assertFails(
      setDoc(doc(asAnonymous(), submissionPath('legacy-1')), {
        id: 'legacy-1',
        content: 'https://example.com/photo.jpg',
        submittedAt: Date.now(),
        status: 'approved',
        storagePath: foreignPaths[0],
        archiveStatus: 'firebase',
      })
    );
  });

  it('owner teacher post with a foreign path is denied, own path allowed', async () => {
    await seedSession(padletSession());
    const teacherPost = (path: string) => ({
      ...photo('sub-1', path, TEACHER_UID),
      authorRole: 'teacher',
    });
    await assertFails(
      setDoc(
        doc(asTeacher(), submissionPath('sub-1')),
        teacherPost(foreignPaths[0])
      )
    );
    await assertSucceeds(
      setDoc(doc(asTeacher(), submissionPath('sub-1')), teacherPost(own()))
    );
  });

  it.each(foreignPaths)('owner update to %s is denied', async (path) => {
    await seedSession(padletSession());
    await seedSubmission('sub-1', photo('sub-1', own()));
    await assertFails(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), {
        storagePath: path,
      })
    );
  });

  it.each(foreignPaths)('author self-edit to %s is denied', async (path) => {
    await seedSession(padletSession({ allowStudentEdit: true }));
    await seedSubmission('sub-1', photo('sub-1', own()));
    await assertFails(
      updateDoc(doc(asStudent(), submissionPath('sub-1')), {
        storagePath: path,
      })
    );
  });

  it('author self-edit cannot drop storagePath', async () => {
    await seedSession(padletSession({ allowStudentEdit: true }));
    await seedSubmission('sub-1', photo('sub-1', own()));
    await assertFails(
      updateDoc(doc(asStudent(), submissionPath('sub-1')), {
        storagePath: deleteField(),
      })
    );
  });

  it('owner update to its own path, or leaving it alone, is allowed', async () => {
    await seedSession(padletSession());
    await seedSubmission('sub-1', photo('sub-1', own()));
    await assertSucceeds(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), {
        storagePath: own().replace('photo.jpg', 'retake.jpg'),
      })
    );
    await assertSucceeds(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), {
        status: 'approved',
      })
    );
  });

  it('owner can still approve a pre-existing legacy-path post', async () => {
    await seedSession(legacySession());
    await seedSubmission(
      'sub-1',
      photo('sub-1', `activity_wall_photos/${SESSION_ID}/sub-1`)
    );
    await assertSucceeds(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), {
        status: 'pending',
      })
    );
  });

  it('admin update to a foreign path is denied, own path allowed', async () => {
    await seedAdmin();
    await seedSession(padletSession());
    await seedSubmission('sub-1', photo('sub-1', own()));
    await assertFails(
      updateDoc(doc(asAdmin(), submissionPath('sub-1')), {
        storagePath: foreignPaths[0],
      })
    );
    await assertSucceeds(
      updateDoc(doc(asAdmin(), submissionPath('sub-1')), {
        storagePath: own().replace('photo.jpg', 'retake.jpg'),
      })
    );
  });

  it('unrelated teacher can neither rewrite the path nor read the post', async () => {
    await seedSession(padletSession());
    await seedSubmission('sub-1', photo('sub-1', own()));
    await assertFails(
      updateDoc(doc(asOtherTeacher(), submissionPath('sub-1')), {
        storagePath: own().replace('photo.jpg', 'retake.jpg'),
      })
    );
    await assertFails(getDoc(doc(asOtherTeacher(), submissionPath('sub-1'))));
  });

  it('reads: owner, admin and the author allowed; anonymous and another student denied', async () => {
    await seedAdmin();
    await seedSession(padletSession({ studentsCanSeePosts: false }));
    await seedSubmission('sub-1', photo('sub-1', own()));
    await assertSucceeds(getDoc(doc(asTeacher(), submissionPath('sub-1'))));
    await assertSucceeds(getDoc(doc(asAdmin(), submissionPath('sub-1'))));
    await assertSucceeds(getDoc(doc(asStudent(), submissionPath('sub-1'))));
    await assertFails(getDoc(doc(asAnonymous(), submissionPath('sub-1'))));
    await assertFails(
      getDoc(doc(asStudent(OTHER_STUDENT_UID), submissionPath('sub-1')))
    );
  });
});

describe('activity wall submissions — size bounds', () => {
  it('denies a create with an oversize title', async () => {
    await seedSession(padletSession());
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ title: 'x'.repeat(201) })
      )
    );
  });

  it('allows a create with a title at the bound', async () => {
    await seedSession(padletSession());
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ title: 'x'.repeat(200) })
      )
    );
  });

  it('denies an owner update that grows the title past the bound', async () => {
    await seedSession(padletSession());
    await seedSubmission('sub-1', newSubmission({ id: 'sub-1' }));
    await assertFails(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), {
        title: 'x'.repeat(201),
      })
    );
  });

  it('denies a linkPreview carrying an unknown key', async () => {
    await seedSession(padletSession({ allowedTypes: { link: true } }));
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({
          type: 'link',
          content: 'https://example.com',
          linkPreview: { title: 'ok', script: '<img>' },
        })
      )
    );
  });

  it('denies a linkPreview with an oversize description', async () => {
    await seedSession(padletSession({ allowedTypes: { link: true } }));
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({
          type: 'link',
          content: 'https://example.com',
          linkPreview: { description: 'x'.repeat(501) },
        })
      )
    );
  });

  it('allows a well-formed linkPreview', async () => {
    await seedSession(padletSession({ allowedTypes: { link: true } }));
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({
          type: 'link',
          content: 'https://example.com',
          linkPreview: {
            title: 'Example',
            description: 'A page',
            image: 'https://example.com/og.png',
            domain: 'example.com',
            videoId: 'abc123',
          },
        })
      )
    );
  });
});

describe('activity wall submissions — owner update type checks', () => {
  beforeEach(async () => {
    await seedSession(padletSession());
    await seedSubmission('sub-1', newSubmission({ id: 'sub-1' }));
  });

  it('denies a type-confused pinned value', async () => {
    await assertFails(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), { pinned: 'yes' })
    );
  });

  it('denies a type-confused order value', async () => {
    await assertFails(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), { order: 'first' })
    );
  });

  it('denies rewriting type to an unknown value', async () => {
    await assertFails(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), { type: 'sticker' })
    );
  });
});

describe('activity wall submissions — author self-read', () => {
  beforeEach(async () => {
    await seedSession(padletSession());
    await seedSubmission(
      'sub-mine',
      newSubmission({ id: 'sub-mine', authorUid: STUDENT_UID })
    );
    await seedSubmission(
      'sub-theirs',
      newSubmission({ id: 'sub-theirs', authorUid: OTHER_STUDENT_UID })
    );
  });

  it('author can get their own post on a non-public wall', async () => {
    await assertSucceeds(getDoc(doc(asStudent(), submissionPath('sub-mine'))));
  });

  it('author can query their own posts with a matching authorUid filter', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(
            asStudent(),
            `activity_wall_sessions/${SESSION_ID}/submissions`
          ),
          where('authorUid', '==', STUDENT_UID)
        )
      )
    );
  });

  it("a different student cannot get another student's pending post", async () => {
    await seedSubmission(
      'sub-theirs-pending',
      newSubmission({
        id: 'sub-theirs-pending',
        authorUid: OTHER_STUDENT_UID,
        status: 'pending',
      })
    );
    await assertFails(
      getDoc(doc(asStudent(), submissionPath('sub-theirs-pending')))
    );
  });

  it("a different student cannot get another student's post while the wall is hidden", async () => {
    await seedSession(padletSession({ studentsCanSeePosts: false }));
    await assertFails(getDoc(doc(asStudent(), submissionPath('sub-theirs'))));
  });

  it('a student query without the authorUid filter is denied', async () => {
    await assertFails(
      getDocs(
        collection(
          asStudent(),
          `activity_wall_sessions/${SESSION_ID}/submissions`
        )
      )
    );
  });
});

describe('activity wall submissions — padlet access gate', () => {
  it('signed-in non-student denied on an SSO-only wall', async () => {
    await seedSession(padletSession({ allowGuests: false }));
    await assertFails(
      setDoc(
        doc(asSignedInNonStudent(), submissionPath('sub-1')),
        newSubmission({ authorUid: NON_STUDENT_UID })
      )
    );
  });

  it('signed-in non-student allowed on a guest wall', async () => {
    await seedSession(padletSession({ allowGuests: true }));
    await assertSucceeds(
      setDoc(
        doc(asSignedInNonStudent(), submissionPath('sub-1')),
        newSubmission({ authorUid: NON_STUDENT_UID })
      )
    );
  });

  it('studentRole user allowed on an SSO-only wall', async () => {
    await seedSession(padletSession({ allowGuests: false }));
    await assertSucceeds(
      setDoc(doc(asStudent(), submissionPath('sub-1')), newSubmission())
    );
  });
});

describe('activity wall submissions — create-time moderation fields', () => {
  it('create with pinned: true is denied', async () => {
    await seedSession(padletSession());
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ pinned: true })
      )
    );
  });

  it('create with order allowed on a timeline session', async () => {
    await seedSession(padletSession({ layout: 'timeline' }));
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ order: 1.5 })
      )
    );
  });

  it('student self-edit cannot set pinned', async () => {
    await seedSession(padletSession({ allowStudentEdit: true }));
    await seedSubmission('sub-1', newSubmission({ id: 'sub-1' }));
    await assertFails(
      updateDoc(doc(asStudent(), submissionPath('sub-1')), { pinned: true })
    );
  });
});

describe('activity wall submissions — published gallery hides pending posts', () => {
  beforeEach(async () => {
    await seedSession(padletSession({ publiclyShared: true }));
    await seedSubmission(
      'sub-pending',
      newSubmission({ id: 'sub-pending', status: 'pending' })
    );
    await seedSubmission(
      'sub-approved',
      newSubmission({ id: 'sub-approved', status: 'approved' })
    );
  });

  it('anonymous gallery viewer cannot get a pending post', async () => {
    await assertFails(
      getDoc(doc(asAnonymous(), submissionPath('sub-pending')))
    );
  });

  it('anonymous gallery viewer can get an approved post', async () => {
    await assertSucceeds(
      getDoc(doc(asAnonymous(), submissionPath('sub-approved')))
    );
  });

  it('a status-filtered gallery query succeeds', async () => {
    await assertSucceeds(
      getDocs(
        query(
          collection(
            asAnonymous(),
            `activity_wall_sessions/${SESSION_ID}/submissions`
          ),
          where('status', '==', 'approved')
        )
      )
    );
  });

  it('an unfiltered gallery query is denied', async () => {
    await assertFails(
      getDocs(
        collection(
          asAnonymous(),
          `activity_wall_sessions/${SESSION_ID}/submissions`
        )
      )
    );
  });

  it('the owning teacher still reads pending posts', async () => {
    await assertSucceeds(
      getDoc(doc(asTeacher(), submissionPath('sub-pending')))
    );
  });

  it('an unfiltered gallery query still succeeds on a legacy session', async () => {
    await seedSession(legacySession({ publiclyShared: true }));
    await assertSucceeds(
      getDocs(
        collection(
          asAnonymous(),
          `activity_wall_sessions/${SESSION_ID}/submissions`
        )
      )
    );
  });
});

describe('short_links — teacher-minted gallery codes', () => {
  const shortLink = (overrides: Record<string, unknown> = {}) => ({
    code: 'abc123',
    destination: 'https://spartboard.web.app/activity-wall/gallery/share-xyz',
    createdBy: TEACHER_UID,
    createdByEmail: 'teacher@example.com',
    createdAt: 1_700_000,
    clicks: 0,
    ...overrides,
  });

  it('teacher can mint a gallery short link', async () => {
    await assertSucceeds(
      setDoc(doc(asTeacher(), 'short_links/abc123'), shortLink())
    );
  });

  it('teacher cannot mint a link to an arbitrary destination', async () => {
    await assertFails(
      setDoc(
        doc(asTeacher(), 'short_links/abc123'),
        shortLink({ destination: 'https://evil.example.com/phish' })
      )
    );
  });

  it('teacher cannot mint a gallery path on a foreign host', async () => {
    await assertFails(
      setDoc(
        doc(asTeacher(), 'short_links/abc123'),
        shortLink({
          destination:
            'https://evil.example.com/activity-wall/gallery/share-xyz',
        })
      )
    );
  });

  it('teacher cannot mint a look-alike host', async () => {
    await assertFails(
      setDoc(
        doc(asTeacher(), 'short_links/abc123'),
        shortLink({
          destination:
            'https://spartboard.web.app.evil.com/activity-wall/gallery/share-xyz',
        })
      )
    );
  });

  it('teacher can mint a dev preview-channel gallery link', async () => {
    await assertSucceeds(
      setDoc(
        doc(asTeacher(), 'short_links/abc123'),
        shortLink({
          destination:
            'https://spartboard--dev-paul-1a2b3c4d.web.app/activity-wall/gallery/share-xyz',
        })
      )
    );
  });

  it('teacher can mint a firebaseapp.com gallery link', async () => {
    await assertSucceeds(
      setDoc(
        doc(asTeacher(), 'short_links/abc123'),
        shortLink({
          destination:
            'https://spartboard.firebaseapp.com/activity-wall/gallery/share-xyz',
        })
      )
    );
  });

  it('teacher cannot mint a link attributed to someone else', async () => {
    await assertFails(
      setDoc(
        doc(asTeacher(), 'short_links/abc123'),
        shortLink({ createdBy: OTHER_STUDENT_UID })
      )
    );
  });

  it('a student SSO session cannot mint a gallery short link', async () => {
    await assertFails(
      setDoc(
        doc(asStudent(), 'short_links/stu123'),
        shortLink({ code: 'stu123', createdBy: STUDENT_UID })
      )
    );
  });

  it('anonymous caller cannot mint a gallery short link', async () => {
    await assertFails(
      setDoc(
        doc(asAnonymous(), 'short_links/abc123'),
        shortLink({ createdBy: ANON_UID, createdByEmail: '' })
      )
    );
  });
});

describe('activity wall submissions — the archive queue only takes real uploads', () => {
  const HOUR = 60 * 60 * 1000;
  const photo = (overrides: Record<string, unknown> = {}) =>
    newSubmission({
      type: 'photo',
      content: `activity_wall_media/${SESSION_ID}/sub-1/photo.jpg`,
      storagePath: `activity_wall_media/${SESSION_ID}/sub-1/photo.jpg`,
      archiveStatus: 'firebase',
      ...overrides,
    });

  it('refuses a text post that queues itself for archiving', async () => {
    await seedSession(padletSession({ allowGuests: true }));
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ archiveStatus: 'firebase' })
      )
    );
    await assertFails(
      setDoc(
        doc(asAnonymous(), submissionPath('sub-1')),
        newSubmission({
          authorUid: ANON_UID,
          isGuest: true,
          archiveStatus: 'firebase',
          storagePath: null,
        })
      )
    );
    await assertFails(
      setDoc(
        doc(asTeacher(), submissionPath('sub-1')),
        newSubmission({
          authorUid: TEACHER_UID,
          authorRole: 'teacher',
          archiveStatus: 'firebase',
        })
      )
    );
  });

  it('refuses a post backdated or postdated away from server time', async () => {
    await seedSession(padletSession());
    for (const submittedAt of [0, -5, 1_700_000, Date.now() - 48 * HOUR]) {
      await assertFails(
        setDoc(
          doc(asStudent(), submissionPath('sub-1')),
          newSubmission({ submittedAt })
        )
      );
    }
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        newSubmission({ submittedAt: Date.now() + 48 * HOUR })
      )
    );
    await assertFails(
      setDoc(
        doc(asTeacher(), submissionPath('sub-1')),
        newSubmission({
          authorUid: TEACHER_UID,
          authorRole: 'teacher',
          submittedAt: 1,
        })
      )
    );
  });

  it('still takes a current text post, an upload with its own path, and a teacher post, and they read back', async () => {
    await seedSession(padletSession());
    await assertSucceeds(
      setDoc(doc(asStudent(), submissionPath('sub-1')), photo())
    );
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath('sub-2')),
        newSubmission({ id: 'sub-2', submittedAt: Date.now() - 6 * HOUR })
      )
    );
    await assertSucceeds(
      setDoc(
        doc(asTeacher(), submissionPath('sub-3')),
        newSubmission({
          id: 'sub-3',
          authorUid: TEACHER_UID,
          authorRole: 'teacher',
        })
      )
    );
    await assertSucceeds(getDoc(doc(asStudent(), submissionPath('sub-1'))));
    await assertSucceeds(getDoc(doc(asTeacher(), submissionPath('sub-3'))));
  });

  it('keeps a pending upload readable by its author and the teacher only', async () => {
    await seedSession(padletSession({ moderationEnabled: true }));
    await assertSucceeds(
      setDoc(
        doc(asStudent(), submissionPath('sub-1')),
        photo({ status: 'pending' })
      )
    );
    await assertSucceeds(getDoc(doc(asStudent(), submissionPath('sub-1'))));
    await assertSucceeds(getDoc(doc(asTeacher(), submissionPath('sub-1'))));
    await assertFails(
      getDoc(doc(asStudent(OTHER_STUDENT_UID), submissionPath('sub-1')))
    );
  });

  it('keeps old posts editable by the owner whatever their submittedAt', async () => {
    await seedSession(padletSession());
    await seedSubmission('sub-1', newSubmission({ submittedAt: 1_700_000 }));
    await assertSucceeds(
      updateDoc(doc(asTeacher(), submissionPath('sub-1')), { pinned: true })
    );
  });
});
