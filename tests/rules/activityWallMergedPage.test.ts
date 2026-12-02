// Firestore security-rules coverage for the merged Activity Wall student page
// (docs/plans/shipped/ACTIVITY_WALL_MERGED_STUDENT_PAGE.md): the student-link audience
// reads approved posts while `studentsCanSeePosts` is on, never another
// student's pending post, teachers post auto-approved under moderation, and
// session-level likes/comments follow the wall's own engagement flags.
//
// Requires a running Firestore emulator. Invoke via:
//   pnpm run test:rules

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
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  collection,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-activity-wall-merged-page';
const TEACHER_UID = 'teacher-uid';
const ACTIVITY_ID = 'activity-123';
const SESSION_ID = `${TEACHER_UID}_${ACTIVITY_ID}`;
const STUDENT_UID = 'student-uid';
const OTHER_STUDENT_UID = 'other-student-uid';
const ANON_UID = 'anon-uid';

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

const asAnonymous = () =>
  testEnv
    .authenticatedContext(ANON_UID, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const padletSession = (overrides: Record<string, unknown> = {}) => ({
  id: SESSION_ID,
  activityId: ACTIVITY_ID,
  teacherUid: TEACHER_UID,
  title: 'Wall',
  prompt: 'Post something',
  mode: 'photo',
  moderationEnabled: false,
  identificationMode: 'anonymous',
  updatedAt: 1_000_000,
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

const submissionPath = (submissionId: string) =>
  `activity_wall_sessions/${SESSION_ID}/submissions/${submissionId}`;

const seedSubmission = async (
  submissionId: string,
  data: Record<string, unknown>
) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), submissionPath(submissionId)), data);
  });
};

const submission = (overrides: Record<string, unknown> = {}) => ({
  id: 'sub-1',
  activityId: ACTIVITY_ID,
  content: 'Hello wall',
  submittedAt: 1_700_000,
  status: 'approved',
  type: 'text',
  authorUid: OTHER_STUDENT_UID,
  isGuest: false,
  participantLabel: 'Sam',
  ...overrides,
});

const approvedQuery = (db: ReturnType<typeof asStudent>) =>
  getDocs(
    query(
      collection(db, `activity_wall_sessions/${SESSION_ID}/submissions`),
      where('status', '==', 'approved')
    )
  );

const likePath = (submissionId: string, uid: string) =>
  `activity_wall_sessions/${SESSION_ID}/likes/${submissionId}__${uid}`;

const commentPath = (commentId: string) =>
  `activity_wall_sessions/${SESSION_ID}/comments/${commentId}`;

const like = (submissionId: string, uid: string) => ({
  id: `${submissionId}__${uid}`,
  submissionId,
  authorUid: uid,
  createdAt: 1_700_000,
});

const comment = (
  commentId: string,
  uid: string,
  overrides: Record<string, unknown> = {}
) => ({
  id: commentId,
  submissionId: 'sub-1',
  parentCommentId: null,
  content: 'Nice work',
  participantLabel: 'Sam',
  authorUid: uid,
  createdAt: 1_700_000,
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

describe('merged student page — reading the wall', () => {
  it('student lists approved posts when studentsCanSeePosts is unset', async () => {
    await seedSession(padletSession());
    await seedSubmission('sub-1', submission());
    await assertSucceeds(approvedQuery(asStudent()));
  });

  it('student lists approved posts when studentsCanSeePosts is true', async () => {
    await seedSession(padletSession({ studentsCanSeePosts: true }));
    await seedSubmission('sub-1', submission());
    await assertSucceeds(approvedQuery(asStudent()));
  });

  it('student is denied the approved list when the wall is hidden', async () => {
    await seedSession(padletSession({ studentsCanSeePosts: false }));
    await seedSubmission('sub-1', submission());
    await assertFails(approvedQuery(asStudent()));
  });

  it('student still lists their own posts on a hidden wall', async () => {
    await seedSession(padletSession({ studentsCanSeePosts: false }));
    await seedSubmission('mine', submission({ authorUid: STUDENT_UID }));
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

  it("student cannot read another student's pending post", async () => {
    await seedSession(padletSession({ moderationEnabled: true }));
    await seedSubmission('pending', submission({ status: 'pending' }));
    await assertFails(getDoc(doc(asStudent(), submissionPath('pending'))));
  });

  it('student reads their own pending post', async () => {
    await seedSession(padletSession({ moderationEnabled: true }));
    await seedSubmission(
      'mine-pending',
      submission({ status: 'pending', authorUid: STUDENT_UID })
    );
    await assertSucceeds(
      getDoc(doc(asStudent(), submissionPath('mine-pending')))
    );
  });

  it('guest on an SSO-only wall is denied the approved list', async () => {
    await seedSession(padletSession({ allowGuests: false }));
    await seedSubmission('sub-1', submission());
    await assertFails(approvedQuery(asAnonymous()));
  });

  it('guest on a guest-allowed wall reads approved posts', async () => {
    await seedSession(padletSession({ allowGuests: true }));
    await seedSubmission('sub-1', submission());
    await assertSucceeds(approvedQuery(asAnonymous()));
  });

  it('legacy session (no layout) does not open reads to students', async () => {
    const { layout: _layout, ...legacy } = padletSession();
    await seedSession(legacy);
    await seedSubmission('sub-1', submission());
    await assertFails(approvedQuery(asStudent()));
  });
});

describe('merged student page — teacher posting', () => {
  it('teacher creates an approved post under moderation', async () => {
    await seedSession(padletSession({ moderationEnabled: true }));
    await assertSucceeds(
      setDoc(
        doc(asTeacher(), submissionPath('teacher-1')),
        submission({
          id: 'teacher-1',
          status: 'approved',
          authorUid: TEACHER_UID,
          authorRole: 'teacher',
          participantLabel: 'Ms. Ivers',
        })
      )
    );
  });

  it('student cannot stamp authorRole teacher', async () => {
    await seedSession(padletSession());
    await assertFails(
      setDoc(
        doc(asStudent(), submissionPath('fake-teacher')),
        submission({
          id: 'fake-teacher',
          authorUid: STUDENT_UID,
          authorRole: 'teacher',
        })
      )
    );
  });

  it('teacher post must be approved, not pending', async () => {
    await seedSession(padletSession({ moderationEnabled: true }));
    await assertFails(
      setDoc(
        doc(asTeacher(), submissionPath('teacher-pending')),
        submission({
          id: 'teacher-pending',
          status: 'pending',
          authorUid: TEACHER_UID,
          authorRole: 'teacher',
        })
      )
    );
  });
});

describe('merged student page — session likes and comments', () => {
  it('student likes a post when allowLikes is on', async () => {
    await seedSession(padletSession({ allowLikes: true }));
    await seedSubmission('sub-1', submission());
    await assertSucceeds(
      setDoc(
        doc(asStudent(), likePath('sub-1', STUDENT_UID)),
        like('sub-1', STUDENT_UID)
      )
    );
  });

  it('like is denied when allowLikes is off', async () => {
    await seedSession(padletSession({ allowLikes: false }));
    await assertFails(
      setDoc(
        doc(asStudent(), likePath('sub-1', STUDENT_UID)),
        like('sub-1', STUDENT_UID)
      )
    );
  });

  it('like doc id must be {submissionId}__{uid}', async () => {
    await seedSession(padletSession({ allowLikes: true }));
    await assertFails(
      setDoc(
        doc(asStudent(), likePath('sub-1', OTHER_STUDENT_UID)),
        like('sub-1', STUDENT_UID)
      )
    );
  });

  it('gallery viewer likes on a publicly shared wall', async () => {
    await seedSession(
      padletSession({ allowLikes: true, publiclyShared: true })
    );
    await seedSubmission('sub-1', submission());
    await assertSucceeds(
      setDoc(
        doc(asAnonymous(), likePath('sub-1', ANON_UID)),
        like('sub-1', ANON_UID)
      )
    );
  });

  it('guest on an SSO-only, unshared wall cannot like', async () => {
    await seedSession(padletSession({ allowLikes: true }));
    await assertFails(
      setDoc(
        doc(asAnonymous(), likePath('sub-1', ANON_UID)),
        like('sub-1', ANON_UID)
      )
    );
  });

  it('teacher removes any like', async () => {
    await seedSession(padletSession({ allowLikes: true }));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(ctx.firestore(), likePath('sub-1', STUDENT_UID)),
        like('sub-1', STUDENT_UID)
      );
    });
    await assertSucceeds(
      deleteDoc(doc(asTeacher(), likePath('sub-1', STUDENT_UID)))
    );
  });

  it('a like referencing a submission that never existed is denied', async () => {
    await seedSession(padletSession({ allowLikes: true }));
    await assertFails(
      setDoc(
        doc(asStudent(), likePath('ghost-post', STUDENT_UID)),
        like('ghost-post', STUDENT_UID)
      )
    );
  });

  it('a comment referencing a submission that never existed is denied', async () => {
    await seedSession(padletSession({ allowComments: true }));
    await assertFails(
      setDoc(
        doc(asStudent(), commentPath('c-ghost')),
        comment('c-ghost', STUDENT_UID, { submissionId: 'ghost-post' })
      )
    );
  });

  it('student comments when allowComments is on', async () => {
    await seedSession(padletSession({ allowComments: true }));
    await seedSubmission('sub-1', submission());
    await assertSucceeds(
      setDoc(doc(asStudent(), commentPath('c-1')), comment('c-1', STUDENT_UID))
    );
  });

  it('comment is denied when allowComments is off', async () => {
    await seedSession(padletSession({ allowComments: false }));
    await assertFails(
      setDoc(doc(asStudent(), commentPath('c-1')), comment('c-1', STUDENT_UID))
    );
  });

  it('reply is denied when allowCommentResponses is off', async () => {
    await seedSession(
      padletSession({ allowComments: true, allowCommentResponses: false })
    );
    await assertFails(
      setDoc(
        doc(asStudent(), commentPath('c-2')),
        comment('c-2', STUDENT_UID, { parentCommentId: 'c-1' })
      )
    );
  });

  it('reply succeeds when allowCommentResponses is on', async () => {
    await seedSession(
      padletSession({ allowComments: true, allowCommentResponses: true })
    );
    await seedSubmission('sub-1', submission());
    await assertSucceeds(
      setDoc(
        doc(asStudent(), commentPath('c-2')),
        comment('c-2', STUDENT_UID, { parentCommentId: 'c-1' })
      )
    );
  });

  it('student is denied likes and comments on a hidden wall', async () => {
    await seedSession(
      padletSession({
        allowLikes: true,
        allowComments: true,
        studentsCanSeePosts: false,
      })
    );
    await assertFails(
      getDocs(
        collection(asStudent(), `activity_wall_sessions/${SESSION_ID}/likes`)
      )
    );
    await assertFails(
      getDocs(
        collection(asStudent(), `activity_wall_sessions/${SESSION_ID}/comments`)
      )
    );
    await assertFails(
      setDoc(
        doc(asStudent(), commentPath('c-hidden')),
        comment('c-hidden', STUDENT_UID)
      )
    );
  });

  it('student reads likes and comments on a visible wall', async () => {
    await seedSession(padletSession({ allowLikes: true, allowComments: true }));
    await assertSucceeds(
      getDocs(
        collection(asStudent(), `activity_wall_sessions/${SESSION_ID}/likes`)
      )
    );
    await assertSucceeds(
      getDocs(
        collection(asStudent(), `activity_wall_sessions/${SESSION_ID}/comments`)
      )
    );
  });

  it('nobody can create a comment on a still-pending post — not even the post author', async () => {
    // Reads of this collection are an unfiltered listen (see useWallEngagement.ts),
    // so a comment/like attached to a pending post would leak to the whole
    // class the instant it existed; the boundary has to hold at create time.
    await seedSession(
      padletSession({ moderationEnabled: true, allowComments: true })
    );
    await seedSubmission(
      'pending-mine',
      submission({ status: 'pending', authorUid: STUDENT_UID })
    );
    await assertFails(
      setDoc(
        doc(asStudent(), commentPath('c-on-pending')),
        comment('c-on-pending', STUDENT_UID, { submissionId: 'pending-mine' })
      )
    );
  });

  it('nobody can create a like on a still-pending post', async () => {
    await seedSession(
      padletSession({ moderationEnabled: true, allowLikes: true })
    );
    await seedSubmission(
      'pending-other',
      submission({ status: 'pending', authorUid: OTHER_STUDENT_UID })
    );
    await assertFails(
      setDoc(
        doc(asStudent(), likePath('pending-other', STUDENT_UID)),
        like('pending-other', STUDENT_UID)
      )
    );
  });

  it('the owner cannot create a comment on a pending post either', async () => {
    await seedSession(
      padletSession({ moderationEnabled: true, allowComments: true })
    );
    await seedSubmission(
      'pending-other',
      submission({ status: 'pending', authorUid: OTHER_STUDENT_UID })
    );
    await assertFails(
      setDoc(
        doc(asTeacher(), commentPath('c-teacher-on-pending')),
        comment('c-teacher-on-pending', TEACHER_UID, {
          submissionId: 'pending-other',
        })
      )
    );
  });

  it('a student can still comment on an approved post', async () => {
    await seedSession(
      padletSession({ moderationEnabled: true, allowComments: true })
    );
    await seedSubmission(
      'approved-1',
      submission({ status: 'approved', authorUid: OTHER_STUDENT_UID })
    );
    await assertSucceeds(
      setDoc(
        doc(asStudent(), commentPath('c-on-approved')),
        comment('c-on-approved', STUDENT_UID, { submissionId: 'approved-1' })
      )
    );
  });
});

describe('merged student page — engagement on a closed wall', () => {
  it('student cannot like a closed wall', async () => {
    await seedSession(
      padletSession({ allowLikes: true, acceptingResponses: false })
    );
    await assertFails(
      setDoc(
        doc(asStudent(), likePath('sub-1', STUDENT_UID)),
        like('sub-1', STUDENT_UID)
      )
    );
  });

  it('student cannot comment on a closed wall', async () => {
    await seedSession(
      padletSession({ allowComments: true, acceptingResponses: false })
    );
    await assertFails(
      setDoc(
        doc(asStudent(), commentPath('c-closed')),
        comment('c-closed', STUDENT_UID)
      )
    );
  });

  it('owner may still like and comment on a closed wall', async () => {
    await seedSession(
      padletSession({
        allowLikes: true,
        allowComments: true,
        acceptingResponses: false,
      })
    );
    await seedSubmission('sub-1', submission());
    await assertSucceeds(
      setDoc(
        doc(asTeacher(), likePath('sub-1', TEACHER_UID)),
        like('sub-1', TEACHER_UID)
      )
    );
    await assertSucceeds(
      setDoc(
        doc(asTeacher(), commentPath('c-owner')),
        comment('c-owner', TEACHER_UID)
      )
    );
  });

  it('student likes and comments while the wall is open', async () => {
    await seedSession(padletSession({ allowLikes: true, allowComments: true }));
    await seedSubmission('sub-1', submission());
    await assertSucceeds(
      setDoc(
        doc(asStudent(), likePath('sub-1', STUDENT_UID)),
        like('sub-1', STUDENT_UID)
      )
    );
    await assertSucceeds(
      setDoc(
        doc(asStudent(), commentPath('c-open')),
        comment('c-open', STUDENT_UID)
      )
    );
  });
});

describe('merged student page — self-edit and moderation', () => {
  const seedOwnApprovedPost = async (
    sessionOverrides: Record<string, unknown> = {}
  ) => {
    await seedSession(
      padletSession({ allowStudentEdit: true, ...sessionOverrides })
    );
    await seedSubmission(
      'mine',
      submission({ authorUid: STUDENT_UID, status: 'approved' })
    );
  };

  it('moderated content edit must move status back to pending', async () => {
    await seedOwnApprovedPost({ moderationEnabled: true });
    await assertSucceeds(
      updateDoc(doc(asStudent(), submissionPath('mine')), {
        content: 'Rewritten',
        editedAt: 1_800_000,
        status: 'pending',
      })
    );
  });

  it('moderated content edit cannot keep status approved', async () => {
    await seedOwnApprovedPost({ moderationEnabled: true });
    await assertFails(
      updateDoc(doc(asStudent(), submissionPath('mine')), {
        content: 'Rewritten',
        editedAt: 1_800_000,
      })
    );
  });

  // A title or label is shown on the approved card, so it goes back to review too (UiNs).
  it('moderated title or label edit must return to review', async () => {
    await seedOwnApprovedPost({ moderationEnabled: true });
    for (const field of ['title', 'label']) {
      await assertFails(
        updateDoc(doc(asStudent(), submissionPath('mine')), {
          [field]: 'New text',
          editedAt: 1_800_000,
        })
      );
      await assertSucceeds(
        updateDoc(doc(asStudent(), submissionPath('mine')), {
          [field]: 'New text',
          status: 'pending',
          editedAt: 1_800_000,
        })
      );
      await seedOwnApprovedPost({ moderationEnabled: true });
    }
  });

  it('moderated placement-only edit leaves status untouched', async () => {
    await seedOwnApprovedPost({ moderationEnabled: true });
    await assertSucceeds(
      updateDoc(doc(asStudent(), submissionPath('mine')), {
        sectionId: 'col-2',
        editedAt: 1_800_000,
      })
    );
  });

  it('unmoderated content edit keeps status approved', async () => {
    await seedOwnApprovedPost();
    await assertSucceeds(
      updateDoc(doc(asStudent(), submissionPath('mine')), {
        content: 'Rewritten',
        editedAt: 1_800_000,
      })
    );
  });

  it('unmoderated edit cannot flip status', async () => {
    await seedOwnApprovedPost();
    await assertFails(
      updateDoc(doc(asStudent(), submissionPath('mine')), {
        content: 'Rewritten',
        editedAt: 1_800_000,
        status: 'pending',
      })
    );
  });
});
