import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  setDoc,
  updateDoc,
  doc,
  deleteField,
  getDoc,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-quiz-results-override-test';
const SESSION_ID = 'session-override';
const TEACHER_UID = 'teacher-uid-override';
const ANON_UID = 'anon-override-uid';
const CLASS_ID = 'class-override';
const PIN_KEY = 'pin-period_1-01';
const RESPONSE_PATH = `quiz_sessions/${SESSION_ID}/responses/${PIN_KEY}`;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asAnonStudent = () =>
  testEnv
    .authenticatedContext(ANON_UID, {
      email: '',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@school.edu',
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const baseResponse = () => ({
  studentUid: ANON_UID,
  pin: '01',
  classPeriod: 'period_1',
  joinedAt: 1000,
  score: null,
  answers: [],
  status: 'joined' as const,
  completedAttempts: 0,
  preSyncVersion: 0,
  tabSwitchWarnings: 0,
});

const shownOverride = {
  mode: 'shown',
  visibility: 'score-responses-and-answers',
  publishedAt: 1000,
  expiresAt: null,
  revealedAnswers: { q1: 'A' },
};

beforeAll(async () => {
  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  const [hostPart, portPart] = emulatorHost ? emulatorHost.split(':') : [];
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
      host: hostPart || '127.0.0.1',
      port: portPart ? Number(portPart) : 8080,
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `quiz_sessions/${SESSION_ID}`), {
      teacherUid: TEACHER_UID,
      status: 'active',
      code: 'OVERRD',
      classId: CLASS_ID,
      classIds: [CLASS_ID],
    });
  });
});

const seedResponse = async (extra: Record<string, unknown> = {}) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), RESPONSE_PATH), {
      ...baseResponse(),
      status: 'completed',
      ...extra,
    });
  });
};

describe('quiz response CREATE — results publication fields', () => {
  it('control: minimal valid CREATE succeeds', async () => {
    await assertSucceeds(
      setDoc(doc(asAnonStudent(), RESPONSE_PATH), baseResponse())
    );
  });

  it('CREATE with resultsOverride is REJECTED', async () => {
    await assertFails(
      setDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...baseResponse(),
        resultsOverride: shownOverride,
      })
    );
  });

  it('CREATE with revealedAnswers is REJECTED', async () => {
    await assertFails(
      setDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...baseResponse(),
        revealedAnswers: { q1: 'A' },
      })
    );
  });
});

describe('quiz response UPDATE — results publication fields', () => {
  it('student cannot add a resultsOverride', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        resultsOverride: shownOverride,
      })
    );
  });

  it('student cannot clear a Hidden override', async () => {
    await seedResponse({
      resultsOverride: { mode: 'hidden', publishedAt: 1000 },
    });
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        resultsOverride: deleteField(),
      })
    );
  });

  it('student cannot write revealedAnswers', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        revealedAnswers: { q1: 'A' },
      })
    );
  });

  it('teacher can write a resultsOverride', async () => {
    await seedResponse();
    await assertSucceeds(
      updateDoc(doc(asTeacher(), RESPONSE_PATH), {
        resultsOverride: shownOverride,
        revealedAnswers: { q1: 'A' },
      })
    );
  });
});

describe('quiz response — published rubrics are teacher written and student readable', () => {
  const rubrics = { q1: { rubric: { id: 'r1', title: 'Essay' } } };

  it('CREATE with revealedRubrics is REJECTED', async () => {
    await assertFails(
      setDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...baseResponse(),
        revealedRubrics: rubrics,
      })
    );
  });

  it('student cannot write revealedRubrics', async () => {
    await seedResponse();
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        revealedRubrics: rubrics,
      })
    );
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        'resultsOverride.revealedRubrics': rubrics,
      })
    );
  });

  it('teacher can publish revealedRubrics on the response and its override', async () => {
    await seedResponse();
    await assertSucceeds(
      updateDoc(doc(asTeacher(), RESPONSE_PATH), {
        revealedRubrics: rubrics,
        resultsOverride: { ...shownOverride, revealedRubrics: rubrics },
      })
    );
  });

  it('the student reads their own published rubrics', async () => {
    await seedResponse({ revealedRubrics: rubrics });
    const snap = await assertSucceeds(
      getDoc(doc(asAnonStudent(), RESPONSE_PATH))
    );
    expect(snap.data()?.revealedRubrics).toEqual(rubrics);
  });

  it('a retake strips the published rubrics, and keeping them is REJECTED', async () => {
    const retake = {
      status: 'joined',
      answers: [],
      score: null,
      submittedAt: null,
      preSyncVersion: 0,
    };
    await seedResponse({
      completedAttempts: 1,
      revealedRubrics: rubrics,
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-and-responses',
        publishedAt: 1000,
        expiresAt: null,
        revealedRubrics: rubrics,
      },
    });
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...retake,
        revealedRubrics: deleteField(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...retake,
        revealedRubrics: deleteField(),
        'resultsOverride.revealedRubrics': deleteField(),
      })
    );
  });
});

describe('quiz response retake — the published key stays behind (#5811)', () => {
  const keyed = {
    completedAttempts: 1,
    revealedAnswers: { q1: 'A' },
    revealedExplanations: { q1: 'Because' },
    resultsOverride: {
      ...shownOverride,
      revealedRubricExamples: { q1: { c1: 'Example' } },
    },
  };
  const retake = {
    status: 'joined',
    answers: [],
    score: null,
    submittedAt: null,
    preSyncVersion: 0,
  };
  const strip = {
    revealedAnswers: deleteField(),
    revealedExplanations: deleteField(),
    'resultsOverride.revealedAnswers': deleteField(),
    'resultsOverride.revealedRubricExamples': deleteField(),
  };

  it('a retake that strips the key succeeds', async () => {
    await seedResponse(keyed);
    await assertSucceeds(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), { ...retake, ...strip })
    );
  });

  it('a retake with no key on the doc still succeeds', async () => {
    await seedResponse({
      completedAttempts: 1,
      resultsOverride: { mode: 'hidden', publishedAt: 1000 },
    });
    await assertSucceeds(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), retake)
    );
  });

  it('a retake that leaves the key in place is REJECTED', async () => {
    await seedResponse(keyed);
    await assertFails(updateDoc(doc(asAnonStudent(), RESPONSE_PATH), retake));
  });

  it('a retake that leaves the key only in the override is REJECTED', async () => {
    await seedResponse({
      completedAttempts: 1,
      resultsOverride: {
        ...shownOverride,
        revealedExplanations: { q1: 'Because' },
      },
    });
    await assertFails(updateDoc(doc(asAnonStudent(), RESPONSE_PATH), retake));
  });

  it('a retake that writes revealedAnswers onto a doc with none is REJECTED', async () => {
    await seedResponse({ completedAttempts: 1 });
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...retake,
        revealedAnswers: { q1: 'A' },
      })
    );
  });

  it('a retake that adds a key to the override is REJECTED', async () => {
    await seedResponse({
      completedAttempts: 1,
      resultsOverride: shownOverride,
    });
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...retake,
        'resultsOverride.revealedAnswers': deleteField(),
        'resultsOverride.revealedExplanations': { q1: 'Because' },
      })
    );
  });

  it('a retake that keeps revealedAnswers is REJECTED', async () => {
    await seedResponse(keyed);
    const { revealedAnswers: _kept, ...rest } = strip;
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), { ...retake, ...rest })
    );
  });

  it("a retake that keeps the override's key is REJECTED", async () => {
    await seedResponse(keyed);
    const { 'resultsOverride.revealedAnswers': _kept, ...rest } = strip;
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), { ...retake, ...rest })
    );
  });

  it('a retake that deletes the whole override is REJECTED', async () => {
    await seedResponse(keyed);
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...retake,
        revealedAnswers: deleteField(),
        revealedExplanations: deleteField(),
        resultsOverride: deleteField(),
      })
    );
  });

  it('a retake that also changes the override visibility is REJECTED', async () => {
    await seedResponse(keyed);
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...retake,
        ...strip,
        'resultsOverride.visibility': 'score-only',
      })
    );
  });

  it('a retake that clears the grades and picks succeeds', async () => {
    await seedResponse({
      ...keyed,
      grading: { q1: { pointsAwarded: 2, gradedBy: TEACHER_UID, gradedAt: 1 } },
      countedChoices: { attempt: 1, bySection: { s1: ['q1'] } },
    });
    await assertSucceeds(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...retake,
        ...strip,
        grading: deleteField(),
        countedChoices: deleteField(),
      })
    );
  });

  it('an older client retake that leaves grades and picks in place still succeeds', async () => {
    await seedResponse({
      ...keyed,
      grading: { q1: { pointsAwarded: 2, gradedBy: TEACHER_UID, gradedAt: 1 } },
      countedChoices: { attempt: 1, bySection: { s1: ['q1'] } },
    });
    await assertSucceeds(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), { ...retake, ...strip })
    );
  });

  it('a retake that rewrites the grades is REJECTED', async () => {
    await seedResponse({
      ...keyed,
      grading: { q1: { pointsAwarded: 0, gradedBy: TEACHER_UID, gradedAt: 1 } },
    });
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...retake,
        ...strip,
        'grading.q1.pointsAwarded': 2,
      })
    );
  });

  it('a retake that writes its own grades is REJECTED', async () => {
    await seedResponse({ completedAttempts: 1 });
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        ...retake,
        grading: { q1: { pointsAwarded: 2, gradedBy: 'x', gradedAt: 1 } },
      })
    );
  });

  it('a student cannot clear grades or picks outside a retake', async () => {
    await seedResponse({
      grading: { q1: { pointsAwarded: 0, gradedBy: TEACHER_UID, gradedAt: 1 } },
      countedChoices: { attempt: 1, bySection: { s1: ['q1'] } },
    });
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        grading: deleteField(),
      })
    );
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        countedChoices: deleteField(),
      })
    );
  });

  it('a student cannot strip the key outside a retake', async () => {
    await seedResponse(keyed);
    await assertFails(
      updateDoc(doc(asAnonStudent(), RESPONSE_PATH), {
        revealedAnswers: deleteField(),
      })
    );
  });
});
