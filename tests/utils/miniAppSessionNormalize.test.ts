import { describe, it, expect } from 'vitest';
import { normalizeMiniAppSession } from '@/utils/miniAppNormalize';

const SESSION_ID = 'session-abc';

const MINIMAL_INPUT = {
  appId: 'app-1',
  appTitle: 'My App',
  appHtml: '<h1>Hello</h1>',
  teacherUid: 'teacher-uid',
  assignmentName: 'Test Assignment',
  status: 'active' as const,
  createdAt: 1_700_000_000_000,
};

describe('normalizeMiniAppSession — optional field preservation', () => {
  it('preserves classIds when all entries are valid strings (the primary regression)', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      classIds: ['class-a', 'class-b'],
    });
    expect(result.classIds).toEqual(['class-a', 'class-b']);
  });

  it('preserves submissionsEnabled: true', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      submissionsEnabled: true,
    });
    expect(result.submissionsEnabled).toBe(true);
  });

  it('preserves rosterIds when present', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      rosterIds: ['roster-1', 'roster-2'],
    });
    expect(result.rosterIds).toEqual(['roster-1', 'roster-2']);
  });

  it('preserves mode: view-only', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      mode: 'view-only',
    });
    expect(result.mode).toBe('view-only');
  });

  it('preserves mode: submissions', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      mode: 'submissions',
    });
    expect(result.mode).toBe('submissions');
  });

  it('preserves endedAt when present', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      endedAt: 1_700_000_001_000,
    });
    expect(result.endedAt).toBe(1_700_000_001_000);
  });
});

describe('normalizeMiniAppSession — required field defaults', () => {
  it('sets id from sessionId argument (overrides any id in data)', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      id: 'wrong-id',
    });
    expect(result.id).toBe(SESSION_ID);
  });

  it('defaults appTitle to "Mini App" when absent', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      appTitle: undefined,
    });
    expect(result.appTitle).toBe('Mini App');
  });

  it('defaults appId to empty string when absent', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      appId: undefined,
    });
    expect(result.appId).toBe('');
  });

  it('defaults teacherUid to empty string when absent', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      teacherUid: undefined,
    });
    expect(result.teacherUid).toBe('');
  });

  it('defaults appHtml to empty string when absent', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      appHtml: undefined,
    });
    expect(result.appHtml).toBe('');
  });

  it('defaults status to "active" for any non-ended value', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      status: undefined,
    });
    expect(result.status).toBe('active');
  });

  it('preserves "ended" status correctly', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      status: 'ended',
    });
    expect(result.status).toBe('ended');
  });

  it('generates assignmentName from title + date when blank', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      assignmentName: '',
      appTitle: 'Science App',
      createdAt: 1_700_000_000_000,
    });
    expect(result.assignmentName).toMatch(/Science App/);
  });

  it('preserves a non-blank assignmentName', () => {
    const result = normalizeMiniAppSession(SESSION_ID, {
      ...MINIMAL_INPUT,
      assignmentName: 'My Assignment',
    });
    expect(result.assignmentName).toBe('My Assignment');
  });

  it('endedAt is absent when not present in data', () => {
    const result = normalizeMiniAppSession(SESSION_ID, MINIMAL_INPUT);
    expect(result.endedAt).toBeUndefined();
  });
});
