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
  getDocs,
  doc,
  collection,
  query,
  where,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-lti-collections-test';

const STATE_ID = 'oidc-state-1';
const LAUNCH_CODE = 'launch-code-1';
const CONTEXT_ID = 'lti-context-1';
const PSEUDONYM_UID = 'lti-pseudonym-uid-1';
const RESOURCE_LINK_ID = 'resource-link-1';

const TEACHER_UID = 'teacher-uid-1';
const STUDENT_UID = 'student-uid-1';

const OTHER_TEACHER_UID = 'teacher-uid-2';

const STATE_PATH = `lti_oidc_state/${STATE_ID}`;
const LAUNCH_CODE_PATH = `lti_launch_codes/${LAUNCH_CODE}`;
const COURSE_LINK_PATH = `lti_course_links/${CONTEXT_ID}`;
const CO_LINK_PATH = `lti_course_links/${CONTEXT_ID}~${TEACHER_UID}`;
const GRADE_LINK_PATH = `lti_grade_links/${PSEUDONYM_UID}/resources/${RESOURCE_LINK_ID}`;
const TOOL_COLUMN_PATH = `lti_tool_columns/session-1/sections/${CONTEXT_ID}`;
const TOOL_COLUMN_PREFS_PATH = `lti_tool_columns_prefs/${TEACHER_UID}_${CONTEXT_ID}`;
const SEEN_SECTION_PATH = `users/${TEACHER_UID}/lti_seen_sections/${CONTEXT_ID}`;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@school.edu',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asStudentRole = () =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
      email: '',
      studentRole: true,
      classIds: ['class-A'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asOtherTeacher = () =>
  testEnv
    .authenticatedContext(OTHER_TEACHER_UID, {
      email: 'other@school.edu',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asUnauth = () => testEnv.unauthenticatedContext().firestore();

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
    const db = ctx.firestore();
    await setDoc(doc(db, STATE_PATH), {
      nonce: 'nonce-abc',
      createdAt: 1000,
    });
    await setDoc(doc(db, LAUNCH_CODE_PATH), {
      sub: PSEUDONYM_UID,
      createdAt: 1000,
    });
    await setDoc(doc(db, COURSE_LINK_PATH), {
      teacherUid: TEACHER_UID,
      contextId: CONTEXT_ID,
    });
    await setDoc(doc(db, `lti_course_links/ctx-other~${TEACHER_UID}`), {
      teacherUid: TEACHER_UID,
      contextId: 'ctx-other',
    });
    await setDoc(doc(db, `lti_course_links/ctx-other`), {
      teacherUid: OTHER_TEACHER_UID,
      contextId: 'ctx-other',
    });
    await setDoc(doc(db, CO_LINK_PATH), {
      teacherUid: TEACHER_UID,
      contextId: CONTEXT_ID,
    });
    await setDoc(doc(db, GRADE_LINK_PATH), {
      lineitemUrl: 'https://schoology.example/lineitem/1',
      resourceLinkId: RESOURCE_LINK_ID,
    });
    await setDoc(doc(db, SEEN_SECTION_PATH), {
      contextId: CONTEXT_ID,
      contextTitle: 'Algebra 1 · P1',
      sessionId: 'sess-1',
      kind: 'quiz',
    });
  });
});

describe('lti_seen_sections — per-teacher inventory', () => {
  it('lets the owning teacher read their own seen-section', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), SEEN_SECTION_PATH)));
  });

  it('denies a DIFFERENT teacher reading it', async () => {
    await assertFails(getDoc(doc(asOtherTeacher(), SEEN_SECTION_PATH)));
  });

  it('denies a studentRole client reading it', async () => {
    await assertFails(getDoc(doc(asStudentRole(), SEEN_SECTION_PATH)));
  });

  it('denies an unauthenticated client reading it', async () => {
    await assertFails(getDoc(doc(asUnauth(), SEEN_SECTION_PATH)));
  });

  it('denies the owner WRITING it (server-only)', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), SEEN_SECTION_PATH), { contextId: CONTEXT_ID })
    );
  });
});

describe('LTI collections — unauthenticated client', () => {
  it('cannot read lti_oidc_state', async () => {
    await assertFails(getDoc(doc(asUnauth(), STATE_PATH)));
  });

  it('cannot write lti_oidc_state', async () => {
    await assertFails(setDoc(doc(asUnauth(), STATE_PATH), { nonce: 'x' }));
  });

  it('cannot read lti_launch_codes', async () => {
    await assertFails(getDoc(doc(asUnauth(), LAUNCH_CODE_PATH)));
  });

  it('cannot write lti_launch_codes', async () => {
    await assertFails(setDoc(doc(asUnauth(), LAUNCH_CODE_PATH), { sub: 'x' }));
  });

  it('cannot read lti_course_links', async () => {
    await assertFails(getDoc(doc(asUnauth(), COURSE_LINK_PATH)));
  });

  it('cannot write lti_course_links', async () => {
    await assertFails(
      setDoc(doc(asUnauth(), COURSE_LINK_PATH), { teacherUid: 'x' })
    );
  });

  it('cannot read lti_grade_links resource', async () => {
    await assertFails(getDoc(doc(asUnauth(), GRADE_LINK_PATH)));
  });

  it('cannot write lti_grade_links resource', async () => {
    await assertFails(
      setDoc(doc(asUnauth(), GRADE_LINK_PATH), { lineitemUrl: 'x' })
    );
  });
});

describe('LTI collections — authenticated (non-student) client', () => {
  it('can read their own lti_course_links, by doc and by teacherUid query', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), COURSE_LINK_PATH)));
    await assertSucceeds(getDoc(doc(asTeacher(), CO_LINK_PATH)));
    await assertSucceeds(
      getDocs(
        query(
          collection(asTeacher(), 'lti_course_links'),
          where('teacherUid', '==', TEACHER_UID)
        )
      )
    );
  });

  it("cannot read another teacher's lti_course_links or list them all", async () => {
    await assertFails(getDoc(doc(asOtherTeacher(), COURSE_LINK_PATH)));
    await assertFails(getDoc(doc(asOtherTeacher(), CO_LINK_PATH)));
    await assertFails(
      getDocs(
        query(
          collection(asOtherTeacher(), 'lti_course_links'),
          where('teacherUid', '==', TEACHER_UID)
        )
      )
    );
    await assertFails(getDocs(collection(asTeacher(), 'lti_course_links')));
  });

  it('cannot write a co-teacher link (server-only)', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), CO_LINK_PATH), { teacherUid: TEACHER_UID })
    );
    await assertFails(
      setDoc(
        doc(asOtherTeacher(), `${COURSE_LINK_PATH}~${OTHER_TEACHER_UID}`),
        {
          teacherUid: OTHER_TEACHER_UID,
          contextId: CONTEXT_ID,
        }
      )
    );
  });

  it('cannot read lti_grade_links resource (server-internal)', async () => {
    await assertFails(getDoc(doc(asTeacher(), GRADE_LINK_PATH)));
  });

  it('cannot read lti_oidc_state (server-internal)', async () => {
    await assertFails(getDoc(doc(asTeacher(), STATE_PATH)));
  });

  it('cannot read lti_launch_codes (server-internal)', async () => {
    await assertFails(getDoc(doc(asTeacher(), LAUNCH_CODE_PATH)));
  });

  it('cannot write lti_oidc_state', async () => {
    await assertFails(setDoc(doc(asTeacher(), STATE_PATH), { nonce: 'x' }));
  });

  it('cannot write lti_launch_codes', async () => {
    await assertFails(setDoc(doc(asTeacher(), LAUNCH_CODE_PATH), { sub: 'x' }));
  });

  it('cannot write lti_course_links (server-only — no context_id squatting)', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), COURSE_LINK_PATH), { teacherUid: TEACHER_UID })
    );
  });

  it('cannot write lti_grade_links resource (server-only)', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), GRADE_LINK_PATH), { lineitemUrl: 'x' })
    );
  });

  it('cannot read or write lti_tool_columns (server-only, holds AGS URLs)', async () => {
    await assertFails(getDoc(doc(asTeacher(), TOOL_COLUMN_PATH)));
    await assertFails(
      setDoc(doc(asTeacher(), TOOL_COLUMN_PATH), { lineitemUrl: 'x' })
    );
  });

  it('cannot read or write lti_tool_columns_prefs (server-only)', async () => {
    await assertFails(getDoc(doc(asTeacher(), TOOL_COLUMN_PREFS_PATH)));
    await assertFails(
      setDoc(doc(asTeacher(), TOOL_COLUMN_PREFS_PATH), { categoryId: '1' })
    );
  });
});

describe('LTI collections — studentRole-authed client', () => {
  it('cannot read lti_course_links', async () => {
    await assertFails(getDoc(doc(asStudentRole(), COURSE_LINK_PATH)));
  });

  it('cannot read lti_grade_links resource (server-internal)', async () => {
    await assertFails(getDoc(doc(asStudentRole(), GRADE_LINK_PATH)));
  });

  it('cannot read lti_oidc_state (server-internal)', async () => {
    await assertFails(getDoc(doc(asStudentRole(), STATE_PATH)));
  });

  it('cannot read lti_launch_codes (server-internal)', async () => {
    await assertFails(getDoc(doc(asStudentRole(), LAUNCH_CODE_PATH)));
  });

  it('cannot write any LTI collection', async () => {
    await assertFails(setDoc(doc(asStudentRole(), STATE_PATH), { nonce: 'x' }));
    await assertFails(
      setDoc(doc(asStudentRole(), LAUNCH_CODE_PATH), { sub: 'x' })
    );
    await assertFails(
      setDoc(doc(asStudentRole(), COURSE_LINK_PATH), { teacherUid: 'x' })
    );
    await assertFails(
      setDoc(doc(asStudentRole(), GRADE_LINK_PATH), { lineitemUrl: 'x' })
    );
  });
});
