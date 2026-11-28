// The costliest real Activity Wall posts land with a margin under Firestore's 1,000-expression limit.
// Requires a running Firestore emulator: pnpm run test:rules

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { withExpressionMargin } from './expressionMargin';

const PROJECT_ID = 'spartboard-aw-expression-budget';
const HOST = 'host-uid';
const COLLAB = 'collab-uid';
const STUDENT = 'student-uid';
const ACTIVITY = 'wall-1';
const SESSION = `${HOST}_${ACTIVITY}`;
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

// About 50 expressions spare (see expressionMargin.ts).
const MARGIN_TERMS = 10;

let env: RulesTestEnvironment;

beforeAll(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const [h, p] = host ? host.split(':') : [];
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: withExpressionMargin(
        readFileSync(RULES_PATH, 'utf8'),
        ['match /activity_wall_sessions/{sessionId}'],
        MARGIN_TERMS
      ),
      host: h || '127.0.0.1',
      port: p ? Number(p) : 8080,
    },
  });
});
afterAll(async () => {
  await env?.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
});

const classIds = Array.from({ length: 10 }, (_, i) => `class-${i}`);
const participant = (role: 'collaborator' | 'viewer') => ({
  role,
  name: 'Someone',
  joinedAt: 1,
});

// A capped, moderated, names-hidden timeline wall with every media type on.
const seedWall = () =>
  env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const uid of [HOST, COLLAB]) {
      const email = `${uid}@orono.k12.mn.us`;
      await setDoc(doc(db, `organizations/orono/members/${email}`), {
        email,
        orgId: 'orono',
        roleId: 'teacher',
        status: 'active',
      });
    }
    await setDoc(doc(db, `activity_wall_sessions/${SESSION}`), {
      id: SESSION,
      activityId: ACTIVITY,
      teacherUid: HOST,
      title: 'Timeline',
      prompt: 'Add an event.',
      mode: 'text',
      layout: 'timeline',
      moderationEnabled: true,
      identificationMode: 'anonymous',
      showNames: false,
      allowGuests: false,
      acceptingResponses: true,
      maxPostsPerStudent: 50,
      allowedTypes: {
        text: true,
        photo: true,
        link: true,
        file: true,
        video: true,
      },
      classIds,
      classId: classIds[0],
      updatedAt: 1,
    });
    // The co-teacher's board is the third listed: the first refuses at the role check, the second as View-Only.
    const shares = {
      'share-1': { mode: 'synced', role: 'viewer' },
      'share-2': { mode: 'view-only', role: 'collaborator' },
      'share-3': { mode: 'synced', role: 'collaborator' },
    } as const;
    for (const [id, s] of Object.entries(shares)) {
      await setDoc(doc(db, `shared_boards/${id}`), {
        originalAuthor: HOST,
        intendedMode: s.mode,
        participants: { [COLLAB]: participant(s.role) },
      });
    }
    await setDoc(
      doc(db, `activity_wall_sessions/${SESSION}/boardAccess/boards`),
      { boardShareIds: Object.keys(shares).map((id) => `${id}/${HOST}`) }
    );
  });

const teacherDb = (uid: string) =>
  env
    .authenticatedContext(uid, {
      email: `${uid}@orono.k12.mn.us`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
// Enrolled in the last of ten classes, so the class gate scans every one.
const studentDb = () =>
  env
    .authenticatedContext(STUDENT, {
      studentRole: true,
      classIds: ['other-class', classIds[9]],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

// What submitPost.ts writes on a timeline wall.
const timeline = {
  activityId: ACTIVITY,
  isGuest: false,
  title: 'The treaty is signed',
  sectionId: 'section-1',
  order: 1_700_000_000_000,
  label: '1783',
};
const linkPreview = {
  domain: 'example.org',
  title: 'x'.repeat(500),
  description: 'x'.repeat(500),
  image: `https://example.org/${'x'.repeat(200)}.png`,
};
const upload = (id: string) => {
  const path = `activity_wall_media/${SESSION}/${id}/photo.png`;
  return {
    type: 'photo',
    content: path,
    storagePath: path,
    archiveStatus: 'firebase',
    fileName: 'photo.png',
    mimeType: 'image/png',
    sizeBytes: 1_000_000,
  };
};
const studentPost = (fields: Record<string, unknown>) => {
  const id = `${STUDENT}__49`;
  return {
    id,
    path: `activity_wall_sessions/${SESSION}/submissions/${id}`,
    data: {
      id,
      authorUid: STUDENT,
      participantLabel: 'Anonymous',
      submittedAt: 1,
      status: 'pending',
      ...timeline,
      ...fields,
    },
  };
};
const teacherPost = (
  uid: string,
  id: string,
  fields: Record<string, unknown>
) => ({
  path: `activity_wall_sessions/${SESSION}/submissions/${id}`,
  data: {
    id,
    authorUid: uid,
    authorRole: 'teacher',
    participantLabel: 'Ms. Rivera',
    submittedAt: 1,
    status: 'approved',
    ...timeline,
    ...fields,
  },
});

const cases: Record<
  string,
  () => { db: ReturnType<typeof studentDb>; path: string; data: object }
> = {
  'a student photo post': () => {
    const p = studentPost(upload(`${STUDENT}__49`));
    return { db: studentDb(), ...p };
  },
  'a student link post with a full preview': () => ({
    db: studentDb(),
    ...studentPost({
      type: 'link',
      content: 'https://example.org/page',
      linkPreview,
    }),
  }),
  'an owner photo upload': () => ({
    db: teacherDb(HOST),
    ...teacherPost(HOST, 'teacher-1', upload('teacher-1')),
  }),
  "a co-teacher's link post through the third listed board": () => ({
    db: teacherDb(COLLAB),
    ...teacherPost(COLLAB, 'teacher-2', {
      type: 'link',
      content: 'https://example.org/page',
      linkPreview,
    }),
  }),
};

describe('Activity Wall posts keep expression headroom', () => {
  for (const [name, build] of Object.entries(cases)) {
    it(`${name} lands with about ${MARGIN_TERMS * 5} expressions spare`, async () => {
      await seedWall();
      const { db, path, data } = build();
      let error = '';
      try {
        await setDoc(doc(db, path), data);
      } catch (e) {
        error = String((e as Error).message);
      }
      expect(error).toBe('');
    });
  }
});
