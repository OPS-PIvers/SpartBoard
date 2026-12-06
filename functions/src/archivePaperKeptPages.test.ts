import { describe, it, expect, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore } from './testing/stubFirestore';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
}));
vi.mock('./functionsInit', () => ({}));
vi.mock('./classlinkShared', () => ({ ALLOWED_ORIGINS: [] }));
vi.mock('./viewAsGuard', () => ({ assertViewAsAllowed: vi.fn() }));
vi.mock('./quizMediaArchive', () => ({
  archiveQuizArtifactCore: vi.fn(),
  buildDefaultArchiveDeps: vi.fn(),
  QUIZ_MEDIA_ARCHIVE_SECRETS: [],
}));
vi.mock('firebase-functions/v2/https', () => ({
  onCall: (_opts: unknown, handler: unknown) => handler,
  HttpsError: class extends Error {},
}));

import type { ArchiveArtifactRequest } from './quizMediaArchive';
import { archiveKeptPagesForScan } from './archivePaperKeptPages';

const page = (scan: string, seat: number, n: number) => ({
  id: `pg_${scan}_${n}`,
  kind: 'paper-page',
  storagePath: `paper_pages/t1/${scan}/${seat}/${n}.webp`,
});

function setup(archiveMap: Record<string, unknown> = {}, seat3Pages = 2) {
  const stub = makeStubFirestore({
    'users/t1/paper_page_scans/scan2': {
      seats: {
        '3': { sessionId: 's1', responseKey: 'r3' },
        '4': { sessionId: 's1', responseKey: 'r4' },
      },
    },
    'quiz_sessions/s1/responses/r3': {
      paperPages: Array.from({ length: seat3Pages }, (_, i) =>
        page('scan2', 3, i + 1)
      ),
      artifactArchive: archiveMap,
    },
    'quiz_sessions/s1/responses/r4': {
      paperPages: [page('scan2', 4, 1)],
    },
  });
  return stub.db as unknown as Firestore;
}

describe('archiveKeptPagesForScan', () => {
  it('archives every unarchived page of the scan', async () => {
    const archive = vi.fn((input: ArchiveArtifactRequest) =>
      Promise.resolve({
        archiveStatus: 'archived' as const,
        driveFileId: input.artifactId,
      })
    );
    const out = await archiveKeptPagesForScan(
      setup({ pg_scan2_2: { archiveStatus: 'failed' } }),
      't1',
      { scanId: 'scan2' },
      archive
    );
    expect(out).toEqual({ attempted: 2, archived: 2 });
    expect(
      archive.mock.calls.map((c) => `${c[0].responseKey}:${c[0].artifactId}`)
    ).toEqual(['r3:pg_scan2_1', 'r4:pg_scan2_1']);
  });

  it('stops after one teacher without Drive and leaves the rest to the sweep', async () => {
    const archive = vi.fn(() =>
      Promise.resolve({ archiveStatus: 'awaiting-drive' as const })
    );
    const out = await archiveKeptPagesForScan(
      setup({}, 20),
      't1',
      { scanId: 'scan2' },
      archive
    );
    expect(out.archived).toBe(0);
    expect(archive.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('ignores another teacher’s scan and swallows archive failures', async () => {
    const archive = vi.fn(() => Promise.reject<never>(new Error('x')));
    expect(
      await archiveKeptPagesForScan(setup(), 't2', { scanId: 'scan2' }, archive)
    ).toEqual({ attempted: 0, archived: 0 });
    expect(
      (
        await archiveKeptPagesForScan(
          setup(),
          't1',
          { scanId: 'scan2' },
          archive
        )
      ).archived
    ).toBe(0);
  });

  it('rejects a malformed scan id', async () => {
    await expect(
      archiveKeptPagesForScan(setup(), 't1', { scanId: '../x' }, vi.fn())
    ).rejects.toThrow();
  });
});
