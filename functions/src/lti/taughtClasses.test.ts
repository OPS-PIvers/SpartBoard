/* eslint-disable @typescript-eslint/require-await -- mock async handlers mirror the Admin SDK surface. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { loadTeacherClassIdsMock } = vi.hoisted(() => ({
  loadTeacherClassIdsMock: vi.fn(),
}));
vi.mock('../studentIdentity', () => ({
  loadTeacherClassIds: loadTeacherClassIdsMock,
}));

import { taughtClassLinkClassIds } from './taughtClasses';

let verified: Record<string, unknown> | undefined;
const docPaths: string[] = [];
const domainOrgs: Record<string, string> = {
  '@orono.k12.mn.us': 'orono',
  '@lakeview.org': 'lakeview',
};
const domainLookups: string[] = [];
const db = {
  collectionGroup: () => {
    let domain = '';
    const q = {
      where: (field: string, _op: string, value: string) => {
        if (field === 'domain') domain = value;
        return q;
      },
      get: async () => {
        domainLookups.push(domain);
        const orgId = domainOrgs[domain];
        return {
          docs: orgId
            ? [
                {
                  ref: {
                    path: `organizations/${orgId}/domains/d1`,
                    parent: { parent: { id: orgId } },
                  },
                },
              ]
            : [],
        };
      },
    };
    return q;
  },
  doc: (path: string) => {
    docPaths.push(path);
    return {
      get: async () => ({
        exists: verified !== undefined,
        data: () => verified,
      }),
    };
  },
} as never;
const CREDS = {
  classlinkClientId: 'id',
  classlinkClientSecret: 'secret',
  tenantUrl: 'https://tenant.example',
};

beforeEach(() => {
  verified = undefined;
  docPaths.length = 0;
  domainLookups.length = 0;
  loadTeacherClassIdsMock.mockReset().mockResolvedValue(new Set(['cl-live']));
});

describe('taughtClassLinkClassIds', () => {
  it('keeps classes on the server-written verified list without a ClassLink call', async () => {
    verified = { classlink: ['cl-1', 'cl-2'], ids: ['cl-1', 'cl-2'] };
    const res = await taughtClassLinkClassIds(
      db,
      'teacher-1',
      'T@orono.k12.mn.us',
      ['cl-1'],
      CREDS
    );
    expect([...res.taught]).toEqual(['cl-1']);
    expect(res.uncertain).toBe(false);
    expect(docPaths).toEqual(['verified_classes/teacher-1']);
    expect(loadTeacherClassIdsMock).not.toHaveBeenCalled();
  });

  it('asks ClassLink by verified email for the rest and drops what it does not list', async () => {
    verified = { classlink: ['cl-1'], ids: ['cl-1', 'schoology:9'] };
    const res = await taughtClassLinkClassIds(
      db,
      'teacher-1',
      ' T@orono.k12.mn.us ',
      ['cl-1', 'cl-live', 'cl-foreign', 'schoology:9'],
      CREDS
    );
    expect([...res.taught].sort()).toEqual(['cl-1', 'cl-live']);
    expect(res.uncertain).toBe(false);
    expect(loadTeacherClassIdsMock).toHaveBeenCalledWith(
      't@orono.k12.mn.us',
      CREDS
    );
  });

  it('confirms nothing for a caller ClassLink does not know as staff', async () => {
    loadTeacherClassIdsMock.mockResolvedValue(null);
    const res = await taughtClassLinkClassIds(
      db,
      'teacher-1',
      't@orono.k12.mn.us',
      ['cl-live'],
      CREDS
    );
    expect(res).toEqual({ taught: new Set(), uncertain: false });
  });

  it('fails closed and flags it when ClassLink cannot answer', async () => {
    loadTeacherClassIdsMock.mockRejectedValue(new Error('unavailable'));
    const res = await taughtClassLinkClassIds(
      db,
      'teacher-1',
      't@orono.k12.mn.us',
      ['cl-live'],
      CREDS
    );
    expect(res).toEqual({ taught: new Set(), uncertain: true });
  });

  it('confirms nothing without an email', async () => {
    const res = await taughtClassLinkClassIds(
      db,
      'teacher-1',
      undefined,
      ['cl-live'],
      CREDS
    );
    expect(res.taught.size).toBe(0);
    expect(loadTeacherClassIdsMock).not.toHaveBeenCalled();
  });

  it('passes Orono ids through with no district lookup', async () => {
    verified = { classlink: ['cl-1'] };
    const res = await taughtClassLinkClassIds(
      db,
      'teacher-1',
      't@orono.k12.mn.us',
      ['cl-1', 'cl-live'],
      CREDS
    );
    expect([...res.taught].sort()).toEqual(['cl-1', 'cl-live']);
    expect(domainLookups).toEqual([]);
  });

  it('matches a qualified id to its raw id on the list and in ClassLink', async () => {
    verified = { classlink: ['lakeview:cl-1', 'cl-2'] };
    const res = await taughtClassLinkClassIds(
      db,
      'teacher-1',
      't@lakeview.org',
      ['cl-1', 'lakeview:cl-2', 'lakeview:cl-live'],
      CREDS
    );
    expect([...res.taught].sort()).toEqual([
      'cl-1',
      'lakeview:cl-2',
      'lakeview:cl-live',
    ]);
  });

  it('keeps another district prefix from matching', async () => {
    verified = { classlink: ['cl-1'] };
    const res = await taughtClassLinkClassIds(
      db,
      'teacher-1',
      't@lakeview.org',
      ['other:cl-1', 'other:cl-live'],
      CREDS
    );
    expect(res.taught.size).toBe(0);
  });
});
