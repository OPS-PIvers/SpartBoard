import { describe, it, expect, vi, type Mock } from 'vitest';
import {
  isSubShareRosterCopyName,
  shareSubShareRosterCopies,
  subShareRosterCopyBody,
  type RosterCopyDrive,
} from '@/utils/subShareRosterCopies';
import type { ClassRoster, SubstituteShareRoster } from '@/types';

const roster = {
  id: 'r1',
  name: 'Period 1',
  driveFileId: 'raw-file-1',
  studentCount: 1,
  createdAt: 0,
  students: [{ id: 's1', firstName: 'Ada', lastName: 'L', pin: '01' }],
  groups: [{ id: 'g1', name: 'Reds', studentIds: ['s1'] }],
  defaultOverridesByStudentId: { s1: { readAloud: true, timeMultiplier: 2 } },
  lastSync: { at: 1, added: ['Ada L'], removed: [] },
} satisfies ClassRoster & { lastSync: unknown };

const shared: SubstituteShareRoster[] = [
  { id: 'r1', name: 'Period 1', driveFileId: 'raw-file-1' },
];

interface Mocks {
  uploadFile: Mock;
  updateFileContent: Mock;
  getFileNameIfExists: Mock;
  listFilePermissions: Mock;
  grantUserReaderPermission: Mock;
}

function drive(overrides: Partial<Mocks> = {}): Mocks & RosterCopyDrive {
  return {
    uploadFile: vi.fn().mockResolvedValue({ id: 'copy-file-1' }),
    updateFileContent: vi.fn().mockResolvedValue(undefined),
    getFileNameIfExists: vi.fn().mockResolvedValue(null),
    listFilePermissions: vi.fn().mockResolvedValue([]),
    grantUserReaderPermission: vi.fn().mockResolvedValue('perm-1'),
    ...overrides,
  };
}

async function bodyOf(blob: Blob): Promise<unknown> {
  return JSON.parse(await blob.text()) as unknown;
}

describe('subShareRosterCopyBody', () => {
  it('keeps names, PINs and groups and nothing else', () => {
    expect(subShareRosterCopyBody(roster)).toEqual({
      version: 2,
      students: roster.students,
      groups: roster.groups,
    });
  });
});

describe('isSubShareRosterCopyName', () => {
  it('matches only this share’s copies', () => {
    expect(isSubShareRosterCopyName('sh1-roster-r1.json', 'sh1')).toBe(true);
    expect(isSubShareRosterCopyName('sh2-roster-r1.json', 'sh1')).toBe(false);
    expect(isSubShareRosterCopyName('r1.json', 'sh1')).toBe(false);
    expect(isSubShareRosterCopyName('sh1-names.json', 'sh1')).toBe(false);
    expect(isSubShareRosterCopyName(null, 'sh1')).toBe(false);
  });
});

describe('shareSubShareRosterCopies', () => {
  it('writes a names-only copy and grants subs the copy, never the raw file', async () => {
    const d = drive();

    const result = await shareSubShareRosterCopies({
      drive: d,
      shareId: 'sh1',
      shared,
      rosters: [roster],
      emails: ['sub@orono.k12.mn.us'],
      scope: 'test',
    });

    expect(result.sharedRosters).toEqual([
      { id: 'r1', name: 'Period 1', driveFileId: 'copy-file-1' },
    ]);
    expect(result.driveGrants).toEqual([
      {
        email: 'sub@orono.k12.mn.us',
        fileId: 'copy-file-1',
        permissionId: 'perm-1',
      },
    ]);
    expect(result.failedPairs).toEqual([]);
    const grantedFiles = d.grantUserReaderPermission.mock.calls.map(
      (c) => c[0] as string
    );
    expect(grantedFiles).not.toContain('raw-file-1');
    const [blob, name, folder] = d.uploadFile.mock.calls[0] as [
      Blob,
      string,
      string,
    ];
    expect(name).toBe('sh1-roster-r1.json');
    expect(folder).toBe('Data/SubShares');
    const body = await bodyOf(blob);
    expect(body).toEqual({
      version: 2,
      students: roster.students,
      groups: roster.groups,
    });
    expect(JSON.stringify(body)).not.toContain('defaultOverridesByStudentId');
    expect(JSON.stringify(body)).not.toContain('lastSync');
  });

  it('rewrites this share’s existing copy in place on update', async () => {
    const d = drive({
      getFileNameIfExists: vi.fn().mockResolvedValue('sh1-roster-r1.json'),
    });

    const result = await shareSubShareRosterCopies({
      drive: d,
      shareId: 'sh1',
      shared,
      rosters: [roster],
      existing: [{ id: 'r1', name: 'Period 1', driveFileId: 'old-copy' }],
      emails: ['sub@orono.k12.mn.us'],
      scope: 'test',
    });

    expect(d.updateFileContent).toHaveBeenCalledWith(
      'old-copy',
      expect.any(Blob)
    );
    expect(d.uploadFile).not.toHaveBeenCalled();
    expect(result.sharedRosters[0].driveFileId).toBe('old-copy');
  });

  it('makes a new copy when an older share still points at the raw file', async () => {
    const d = drive();

    const result = await shareSubShareRosterCopies({
      drive: d,
      shareId: 'sh1',
      shared,
      rosters: [roster],
      existing: shared,
      emails: ['sub@orono.k12.mn.us'],
      scope: 'test',
    });

    expect(d.updateFileContent).not.toHaveBeenCalled();
    expect(d.uploadFile).toHaveBeenCalledTimes(1);
    expect(result.sharedRosters[0].driveFileId).toBe('copy-file-1');
  });

  it('never overwrites a file that is not this share’s copy', async () => {
    const d = drive({
      getFileNameIfExists: vi.fn().mockResolvedValue('r1.json'),
    });

    await shareSubShareRosterCopies({
      drive: d,
      shareId: 'sh1',
      shared,
      rosters: [roster],
      existing: [{ id: 'r1', name: 'Period 1', driveFileId: 'someone-else' }],
      emails: ['sub@orono.k12.mn.us'],
      scope: 'test',
    });

    expect(d.updateFileContent).not.toHaveBeenCalled();
    expect(d.uploadFile).toHaveBeenCalledTimes(1);
  });

  it('grants nothing for a class list that could not be copied', async () => {
    const d = drive({ uploadFile: vi.fn().mockRejectedValue(new Error('x')) });

    const result = await shareSubShareRosterCopies({
      drive: d,
      shareId: 'sh1',
      shared,
      rosters: [roster],
      emails: ['sub@orono.k12.mn.us'],
      scope: 'test',
    });

    expect(d.grantUserReaderPermission).not.toHaveBeenCalled();
    expect(result.driveGrants).toEqual([]);
    expect(result.failedPairs).toEqual([
      { email: 'sub@orono.k12.mn.us', fileId: 'raw-file-1' },
    ]);
  });

  it('keeps this share’s existing copy when the rewrite fails', async () => {
    const d = drive({
      getFileNameIfExists: vi.fn().mockResolvedValue('sh1-roster-r1.json'),
      updateFileContent: vi.fn().mockRejectedValue(new Error('x')),
      uploadFile: vi.fn().mockRejectedValue(new Error('x')),
    });

    const result = await shareSubShareRosterCopies({
      drive: d,
      shareId: 'sh1',
      shared,
      rosters: [roster],
      existing: [{ id: 'r1', name: 'Period 1', driveFileId: 'old-copy' }],
      emails: ['sub@orono.k12.mn.us'],
      scope: 'test',
    });

    expect(result.sharedRosters[0].driveFileId).toBe('old-copy');
    const grantedFiles = d.grantUserReaderPermission.mock.calls.map(
      (c) => c[0] as string
    );
    expect(grantedFiles).toEqual(['old-copy']);
    expect(result.failedPairs).toEqual([]);
  });

  it('skips a class list whose students did not load', async () => {
    const d = drive();

    const result = await shareSubShareRosterCopies({
      drive: d,
      shareId: 'sh1',
      shared,
      rosters: [{ ...roster, students: [], loadError: 'failed' }],
      emails: ['sub@orono.k12.mn.us'],
      scope: 'test',
    });

    expect(d.uploadFile).not.toHaveBeenCalled();
    expect(d.grantUserReaderPermission).not.toHaveBeenCalled();
    expect(result.failedPairs).toHaveLength(1);
  });

  it('grants nothing without Drive', async () => {
    const result = await shareSubShareRosterCopies({
      drive: null,
      shareId: 'sh1',
      shared,
      rosters: [roster],
      emails: ['sub@orono.k12.mn.us'],
      scope: 'test',
    });

    expect(result.driveGrants).toEqual([]);
    expect(result.failedPairs).toHaveLength(1);
  });

  it.each([
    ['without Drive', null],
    [
      'when Drive refuses every call',
      drive({
        uploadFile: vi.fn().mockRejectedValue(new Error('401')),
        getFileNameIfExists: vi.fn().mockRejectedValue(new Error('401')),
      }),
    ],
  ])('keeps the copy the share already points at %s', async (_name, d) => {
    const existing = [{ ...shared[0], driveFileId: 'copy-file-1' }];
    const result = await shareSubShareRosterCopies({
      drive: d,
      shareId: 'sh1',
      shared,
      rosters: [roster],
      existing,
      emails: [],
      scope: 'test',
    });

    expect(result.sharedRosters).toEqual(existing);
  });
});
