import { describe, it, expect } from 'vitest';
import {
  normalizeActivityWallLibraryEntry,
  normalizeActivityWallSubmission,
  normalizeActivityWallSession,
  buildDefaultWall,
  mirrorSessionFromEntry,
} from '@/utils/activityWallNormalize';
import type { ActivityWallIdentificationMode } from '@/types';

const DOC_ID = 'activity-001';

const MINIMAL_INPUT = {
  title: 'Exit Ticket',
  prompt: 'What did you learn today?',
  mode: 'text' as const,
  moderationEnabled: false,
  identificationMode: 'anonymous' as const,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_001_000,
};

describe('normalizeActivityWallLibraryEntry — optional field preservation', () => {
  it('preserves classIds when present (primary Phase 5A regression)', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, {
      ...MINIMAL_INPUT,
      classIds: ['class-a', 'class-b'],
    });
    expect(result.classIds).toEqual(['class-a', 'class-b']);
  });

  it('preserves rosterIds when present', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, {
      ...MINIMAL_INPUT,
      rosterIds: ['roster-1', 'roster-2'],
    });
    expect(result.rosterIds).toEqual(['roster-1', 'roster-2']);
  });

  it('preserves classId (legacy) when it is a non-empty string', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, {
      ...MINIMAL_INPUT,
      classId: 'class-legacy',
    });
    expect(result.classId).toBe('class-legacy');
  });

  it('omits classId when it is an empty string', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, {
      ...MINIMAL_INPUT,
      classId: '',
    });
    expect('classId' in result).toBe(false);
  });

  it('omits classId when absent in the Firestore doc', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, MINIMAL_INPUT);
    expect('classId' in result).toBe(false);
  });
});

describe('normalizeActivityWallLibraryEntry — required field defaults', () => {
  it('uses docId as id when id is absent in the doc', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, MINIMAL_INPUT);
    expect(result.id).toBe(DOC_ID);
  });

  it('uses the stored id when present (overrides docId)', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, {
      ...MINIMAL_INPUT,
      id: 'stored-id',
    });
    expect(result.id).toBe('stored-id');
  });

  it('defaults title to empty string when absent', () => {
    const { title: _removed, ...rest } = MINIMAL_INPUT;
    void _removed;
    const result = normalizeActivityWallLibraryEntry(DOC_ID, rest);
    expect(result.title).toBe('');
  });

  it('defaults prompt to empty string when absent', () => {
    const { prompt: _removed, ...rest } = MINIMAL_INPUT;
    void _removed;
    const result = normalizeActivityWallLibraryEntry(DOC_ID, rest);
    expect(result.prompt).toBe('');
  });

  it('defaults mode to "text" when absent', () => {
    const { mode: _removed, ...rest } = MINIMAL_INPUT;
    void _removed;
    const result = normalizeActivityWallLibraryEntry(DOC_ID, rest);
    expect(result.mode).toBe('text');
  });

  it('defaults moderationEnabled to false when absent', () => {
    const { moderationEnabled: _removed, ...rest } = MINIMAL_INPUT;
    void _removed;
    const result = normalizeActivityWallLibraryEntry(DOC_ID, rest);
    expect(result.moderationEnabled).toBe(false);
  });

  it('coerces truthy moderationEnabled to boolean true', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, {
      ...MINIMAL_INPUT,
      moderationEnabled: true,
    });
    expect(result.moderationEnabled).toBe(true);
  });

  it('defaults identificationMode to "anonymous" when absent', () => {
    const { identificationMode: _removed, ...rest } = MINIMAL_INPUT;
    void _removed;
    const result = normalizeActivityWallLibraryEntry(DOC_ID, rest);
    expect(result.identificationMode).toBe('anonymous');
  });

  it('defaults createdAt to 0 when absent', () => {
    const { createdAt: _removed, ...rest } = MINIMAL_INPUT;
    void _removed;
    const result = normalizeActivityWallLibraryEntry(DOC_ID, rest);
    expect(result.createdAt).toBe(0);
  });

  it('defaults updatedAt to 0 when absent', () => {
    const { updatedAt: _removed, ...rest } = MINIMAL_INPUT;
    void _removed;
    const result = normalizeActivityWallLibraryEntry(DOC_ID, rest);
    expect(result.updatedAt).toBe(0);
  });

  it('preserves a fully-specified entry unchanged aside from derived new-field defaults', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, {
      ...MINIMAL_INPUT,
      id: DOC_ID,
    });
    expect(result).toEqual({
      id: DOC_ID,
      ...MINIMAL_INPUT,
      layout: 'wordcloud',
      allowedTypes: { photo: false, link: false, file: false, video: false },
      appearance: {
        kind: 'gradient',
        value: 'bg-gradient-to-br from-slate-900 to-slate-700',
      },
      allowGuests: true,
      showNames: false,
      maxPostsPerStudent: 0,
      allowStudentEdit: false,
      allowStudentDelete: false,
      acceptingResponses: true,
    });
  });
});

describe('normalizeActivityWallLibraryEntry — legacy layout/allowedTypes derivation', () => {
  it('defaults layout to "wordcloud" for legacy text mode', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, {
      ...MINIMAL_INPUT,
      mode: 'text',
    });
    expect(result.layout).toBe('wordcloud');
    expect(result.allowedTypes).toEqual({
      photo: false,
      link: false,
      file: false,
      video: false,
    });
  });

  it('defaults layout to "wall" and allowedTypes.photo to true for legacy photo mode', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, {
      ...MINIMAL_INPUT,
      mode: 'photo',
    });
    expect(result.layout).toBe('wall');
    expect(result.allowedTypes).toEqual({
      photo: true,
      link: false,
      file: false,
      video: false,
    });
  });

  it('does not override an explicit layout/allowedTypes already on the doc', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, {
      ...MINIMAL_INPUT,
      mode: 'photo',
      layout: 'map',
      allowedTypes: { photo: false, link: true, file: false, video: false },
    });
    expect(result.layout).toBe('map');
    expect(result.allowedTypes).toEqual({
      photo: false,
      link: true,
      file: false,
      video: false,
    });
  });

  it('defaults appearance to the shared gradient default', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, MINIMAL_INPUT);
    expect(result.appearance).toEqual({
      kind: 'gradient',
      value: 'bg-gradient-to-br from-slate-900 to-slate-700',
    });
  });

  it('defaults maxPostsPerStudent to 0 (unlimited) and acceptingResponses to true', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, MINIMAL_INPUT);
    expect(result.maxPostsPerStudent).toBe(0);
    expect(result.acceptingResponses).toBe(true);
    expect(result.allowStudentEdit).toBe(false);
    expect(result.allowStudentDelete).toBe(false);
  });
});

describe('normalizeActivityWallLibraryEntry — legacy identificationMode → allowGuests/showNames', () => {
  const LEGACY_MODES: {
    mode: ActivityWallIdentificationMode;
    showNames: boolean;
  }[] = [
    { mode: 'anonymous', showNames: false },
    { mode: 'pin', showNames: false },
    { mode: 'name', showNames: true },
    { mode: 'name-pin', showNames: true },
  ];

  for (const { mode, showNames } of LEGACY_MODES) {
    it(`maps identificationMode "${mode}" to allowGuests=true, showNames=${showNames}`, () => {
      const result = normalizeActivityWallLibraryEntry(DOC_ID, {
        ...MINIMAL_INPUT,
        identificationMode: mode,
      });
      expect(result.allowGuests).toBe(true);
      expect(result.showNames).toBe(showNames);
    });
  }

  it('respects an explicit allowGuests/showNames already on the doc', () => {
    const result = normalizeActivityWallLibraryEntry(DOC_ID, {
      ...MINIMAL_INPUT,
      identificationMode: 'anonymous',
      allowGuests: false,
      showNames: true,
    });
    expect(result.allowGuests).toBe(false);
    expect(result.showNames).toBe(true);
  });
});

describe('normalizeActivityWallSubmission', () => {
  it('uses the document id even when the stored id names another post', () => {
    const result = normalizeActivityWallSubmission('real-doc', {
      id: 'classmate-post',
      content: 'Hi',
      submittedAt: 1,
      status: 'approved',
    });
    expect(result.id).toBe('real-doc');
  });

  it('normalizes a legacy submission with no type as "text" on a non-photo wall', () => {
    const result = normalizeActivityWallSubmission(
      'sub-1',
      {
        content: 'Hello world',
        submittedAt: 1_700_000_000_000,
        status: 'approved',
      },
      false
    );
    expect(result.type).toBe('text');
    expect(result.id).toBe('sub-1');
  });

  it('normalizes a legacy submission with no type as "photo" when content is a URL on a legacy photo wall', () => {
    const result = normalizeActivityWallSubmission(
      'sub-2',
      {
        content: 'https://example.com/photo.jpg',
        submittedAt: 1_700_000_000_000,
        status: 'approved',
      },
      true
    );
    expect(result.type).toBe('photo');
  });

  it('normalizes a legacy submission as "text" on a legacy photo wall when content is not a URL', () => {
    const result = normalizeActivityWallSubmission(
      'sub-3',
      {
        content: 'not a url',
        submittedAt: 1_700_000_000_000,
        status: 'approved',
      },
      true
    );
    expect(result.type).toBe('text');
  });

  it('preserves an explicit type already on the doc', () => {
    const result = normalizeActivityWallSubmission(
      'sub-4',
      {
        content: 'https://example.com',
        submittedAt: 1_700_000_000_000,
        status: 'approved',
        type: 'link',
      },
      true
    );
    expect(result.type).toBe('link');
  });

  it('defaults status to "approved" when absent and content/submittedAt when absent', () => {
    const result = normalizeActivityWallSubmission('sub-5', {});
    expect(result.status).toBe('approved');
    expect(result.content).toBe('');
    expect(result.submittedAt).toBe(0);
  });
});

describe('normalizeActivityWallSession', () => {
  it('derives layout/allowedTypes/allowGuests/showNames from legacy fields', () => {
    const result = normalizeActivityWallSession('uid_activity-1', {
      title: 'Wall',
      prompt: 'Prompt',
      mode: 'photo',
      identificationMode: 'name',
      moderationEnabled: false,
      activityId: 'activity-1',
      teacherUid: 'uid',
    });
    expect(result.layout).toBe('wall');
    expect(result.allowedTypes).toEqual({
      photo: true,
      link: false,
      file: false,
      video: false,
    });
    expect(result.allowGuests).toBe(true);
    expect(result.showNames).toBe(true);
  });

  it('computes driveVisibility "anyone" when allowGuests is true', () => {
    const result = normalizeActivityWallSession('uid_activity-1', {
      identificationMode: 'anonymous',
      activityId: 'activity-1',
      teacherUid: 'uid',
    });
    expect(result.allowGuests).toBe(true);
    expect(result.driveVisibility).toBe('anyone');
  });

  it('computes driveVisibility "domain" when allowGuests is explicitly false', () => {
    const result = normalizeActivityWallSession('uid_activity-1', {
      allowGuests: false,
      activityId: 'activity-1',
      teacherUid: 'uid',
    });
    expect(result.driveVisibility).toBe('domain');
  });

  it('respects an explicit driveVisibility already on the doc', () => {
    const result = normalizeActivityWallSession('uid_activity-1', {
      allowGuests: true,
      driveVisibility: 'domain',
      activityId: 'activity-1',
      teacherUid: 'uid',
    });
    expect(result.driveVisibility).toBe('domain');
  });
});

describe('buildDefaultWall', () => {
  it('returns a blank entry with sensible defaults when no building defaults are given', () => {
    const result = buildDefaultWall();
    expect(result.title).toBe('');
    expect(result.prompt).toBe('');
    expect(result).not.toHaveProperty('mode');
    expect(result).not.toHaveProperty('identificationMode');
    expect(result.layout).toBe('wall');
    expect(result.allowGuests).toBe(true);
    expect(result.showNames).toBe(false);
    expect(result.acceptingResponses).toBe(true);
    expect(result.maxPostsPerStudent).toBe(0);
    expect(typeof result.id).toBe('string');
    expect(result.id.length).toBeGreaterThan(0);
  });

  it('seeds photo posts, moderation and names from building defaults', () => {
    const result = buildDefaultWall({
      mode: 'photo',
      moderationEnabled: true,
      identificationMode: 'name',
    });
    expect(result.allowedTypes?.photo).toBe(true);
    expect(result.layout).toBe('wall');

    expect(result.moderationEnabled).toBe(true);
    expect(result.showNames).toBe(true);
  });
});

describe('mirrorSessionFromEntry', () => {
  it('leaves out old fields that repeat the new ones', () => {
    const session = mirrorSessionFromEntry(
      normalizeActivityWallLibraryEntry('w1', {
        mode: 'photo',
        identificationMode: 'name',
      }),
      'u1'
    );
    expect(session).not.toHaveProperty('mode');
    expect(session).not.toHaveProperty('identificationMode');
    expect(session).toMatchObject({
      layout: 'wall',
      showNames: true,
      allowedTypes: { photo: true },
    });
  });

  it.each([
    { showNames: true, identificationMode: 'anonymous' },
    { showNames: false, identificationMode: 'name' },
    { showNames: true, identificationMode: 'pin' },
    { showNames: true, identificationMode: 'name-pin' },
  ] as const)(
    'opening an old wall keeps its saved step ($identificationMode, names $showNames)',
    (saved) => {
      const session = mirrorSessionFromEntry(
        normalizeActivityWallLibraryEntry('w1', { layout: 'wall', ...saved }),
        'u1'
      );
      expect(normalizeActivityWallSession('s1', session)).toMatchObject(saved);
    }
  );

  it('computes driveVisibility "anyone" for a guest-allowed entry', () => {
    const entry = buildDefaultWall();
    const session = mirrorSessionFromEntry(entry, 'teacher-uid');
    expect(session.driveVisibility).toBe('anyone');
    expect(session.teacherUid).toBe('teacher-uid');
    expect(session.activityId).toBe(entry.id);
    expect(session.id).toBe(`teacher-uid_${entry.id}`);
  });

  it('computes driveVisibility "domain" when the entry disallows guests', () => {
    const entry = { ...buildDefaultWall(), allowGuests: false };
    const session = mirrorSessionFromEntry(entry, 'teacher-uid');
    expect(session.driveVisibility).toBe('domain');
  });

  it('writes a class list for a wall saved with only classId', () => {
    const session = mirrorSessionFromEntry(
      { ...buildDefaultWall(), classId: 'class-a' },
      'teacher-uid'
    );
    expect(session.classIds).toEqual(['class-a']);
  });

  it('carries classIds/sections/mapCenter onto the session when present', () => {
    const entry = {
      ...buildDefaultWall(),
      classIds: ['class-a'],
      sections: [{ id: 's1', label: 'Column 1' }],
      mapCenter: { lat: 1, lng: 2, zoom: 3 },
    };
    const session = mirrorSessionFromEntry(entry, 'teacher-uid');
    expect(session.classIds).toEqual(['class-a']);
    expect(session.sections).toEqual([{ id: 's1', label: 'Column 1' }]);
    expect(session.mapCenter).toEqual({ lat: 1, lng: 2, zoom: 3 });
  });
});

describe.each([
  ['library entry', normalizeActivityWallLibraryEntry],
  ['session', normalizeActivityWallSession],
])('%s identification', (_label, normalize) => {
  it('derives names from the old field alone', () => {
    const wall = normalize('w1', { identificationMode: 'name-pin' });

    expect(wall.identificationMode).toBe('name-pin');
    expect(wall.showNames).toBe(true);
  });

  it('asks for a name on a names-shown wall saved without the old field', () => {
    expect(normalize('w1', { showNames: true }).identificationMode).toBe(
      'name'
    );
    expect(normalize('w1', { showNames: false }).identificationMode).toBe(
      'anonymous'
    );
  });

  it('leaves both saved values alone when they are both present', () => {
    const wall = normalize('w1', {
      identificationMode: 'anonymous',
      showNames: true,
    });

    expect(wall.identificationMode).toBe('anonymous');
    expect(wall.showNames).toBe(true);
  });
});

describe.each([
  ['library entry', normalizeActivityWallLibraryEntry],
  ['session', normalizeActivityWallSession],
])('%s mode', (_label, normalize) => {
  it('follows the layout on a wall saved without a mode', () => {
    expect(normalize('w1', { layout: 'columns' }).mode).toBe('photo');
    expect(normalize('w1', { layout: 'wordcloud' }).mode).toBe('text');
  });

  it('keeps a saved mode', () => {
    expect(normalize('w1', { layout: 'wall', mode: 'text' }).mode).toBe('text');
  });
});
