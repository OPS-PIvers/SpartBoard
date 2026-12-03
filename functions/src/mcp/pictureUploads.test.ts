import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';

const h = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  deactivated: false,
  uploads: [] as { name: string; type: string; bytes: number }[],
  copies: [] as { folder: string; source: string }[],
  trashed: [] as string[],
  failCopy: '',
  failTrash: '',
}));

vi.mock('./eligibility', () => ({
  isDeactivatedOperatorMember: () => Promise.resolve(h.deactivated),
}));
vi.mock('./drive', () => ({
  assetFolder: (_t: string, name: string) => Promise.resolve(name),
  copyPictureShared: (_t: string, folder: string, source: string) => {
    if (source === h.failCopy) return Promise.reject(new Error('copy failed'));
    h.copies.push({ folder, source });
    return Promise.resolve(`copy-of-${source}`);
  },
  trashDriveFile: (_t: string, id: string) => {
    h.trashed.push(id);
    return Promise.resolve();
  },
  tryTrashDriveFile: (_t: string, id: string) => {
    if (h.failTrash && id.startsWith(h.failTrash))
      return Promise.resolve(false);
    h.trashed.push(id);
    return Promise.resolve(true);
  },
  driveTokenFor: () => Promise.resolve('token'),
  claudePictureFolder: () => Promise.resolve('folder'),
  readDriveBytes: () => Promise.resolve({ data: Buffer.from('x') }),
  uploadPrivateImage: (
    _t: string,
    _f: string,
    bytes: Buffer,
    type: string,
    name: string
  ) => {
    h.uploads.push({ name, type, bytes: bytes.length });
    return Promise.resolve(`drive-${h.uploads.length}`);
  },
}));

import {
  MAX_CARD_PICTURE_BYTES,
  MAX_UPLOADS_PER_TICKET,
  PICTURE_DOC_TTL_MS,
  PICTURE_KEEP_MS,
  PRUNE_MAX_FAILURES,
  SWEEP_MAX_DOCS,
  sweepOldPictures,
  applyCardPictures,
  copyPicturesTo,
  UPLOAD_TICKET_MS,
  cleanName,
  isPictureRef,
  issueUploadTicket,
  resolvePicture,
  savePictureUpload,
} from './pictureUploads';

const docAt = (path: string) => ({
  path,
  get: () => {
    const data = h.docs.get(path);
    return Promise.resolve({
      exists: !!data,
      data: () => data,
      get: (k: string) => data?.[k],
    });
  },
  set: (data: Record<string, unknown>) => {
    h.docs.set(path, data);
    return Promise.resolve();
  },
  update: (data: Record<string, unknown>) => {
    h.docs.set(path, { ...h.docs.get(path), ...data });
    return Promise.resolve();
  },
  delete: () => {
    h.docs.delete(path);
    return Promise.resolve();
  },
});
type Ref = ReturnType<typeof docAt>;
const collection = (c: string) => ({
  doc: (id: string) => ({
    ...docAt(`${c}/${id}`),
    collection: (sub: string) => collection(`${c}/${id}/${sub}`),
  }),
  where: (_f: string, _op: '<', v: number) =>
    makeQuery(
      (k) => k.startsWith(`${c}/`) && !k.slice(c.length + 1).includes('/')
    ).where(_f, _op, v),
});
// A createdAt-ordered query over the docs `match` picks.
const makeQuery = (match: (path: string) => boolean) => {
  const query = (cutoff: number, n: number, after?: string) => ({
    where: (_f: string, _op: '<', v: number) => query(v, n, after),
    orderBy: () => query(cutoff, n, after),
    limit: (m: number) => query(cutoff, m, after),
    startAfter: (d: { ref: { path: string } }) => query(cutoff, n, d.ref.path),
    get: () => {
      const all = [...h.docs.entries()]
        .filter(([k, d]) => match(k) && (d.createdAt as number) < cutoff)
        .sort(
          ([ka, a], [kb, b]) =>
            (a.createdAt as number) - (b.createdAt as number) ||
            ka.localeCompare(kb)
        );
      const from = after ? all.findIndex(([k]) => k === after) + 1 : 0;
      const docs = all.slice(from, from + n).map(([k, d]) => ({
        data: () => d,
        ref: { ...docAt(k), parent: { parent: { id: k.split('/')[1] } } },
      }));
      return Promise.resolve({ docs, size: docs.length, empty: !docs.length });
    },
  });
  return query(Infinity, Infinity);
};
// Collection-group query over users/*/<name>.
const collectionGroup = (name: string) =>
  makeQuery((k) => k.split('/').length === 4 && k.split('/')[2] === name);
const db = {
  doc: docAt,
  collection,
  collectionGroup,
  runTransaction: <T>(
    fn: (tx: {
      get: (r: Ref) => ReturnType<Ref['get']>;
      update: (r: Ref, d: Record<string, unknown>) => void;
    }) => Promise<T>
  ) =>
    fn({
      get: (r) => r.get(),
      update: (r, d) => void r.update(d),
    }),
} as unknown as Firestore;

const ctx = { db, uid: 'u1', email: 'a@b.org', grantId: 'g1' };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
const ticketPath = (t: string) =>
  `mcp_picture_upload_tickets/${createHash('sha256').update(t).digest('hex')}`;

beforeEach(() => {
  h.docs.clear();
  h.uploads = [];
  h.copies = [];
  h.trashed = [];
  h.failCopy = '';
  h.failTrash = '';
  h.deactivated = false;
  h.docs.set('users/u1/mcp_grants/g1', {});
});

describe('picture upload tickets', () => {
  it('issues a ticket with an upload address and a page link', async () => {
    const out = await issueUploadTicket(ctx, 1000);
    expect(out.page_url).toMatch(/\/claude-pictures#/);
    expect(out.page_url.endsWith(out.ticket)).toBe(true);
    expect(h.docs.get(ticketPath(out.ticket))).toMatchObject({
      uid: 'u1',
      expiresAt: 1000 + UPLOAD_TICKET_MS,
    });
    expect(
      (
        h.docs.get(ticketPath(out.ticket))?.expireAt as { toMillis(): number }
      ).toMillis()
    ).toBe(1000 + UPLOAD_TICKET_MS);
  });
});

describe('old picture cleanup', () => {
  it('trashes week-old pictures when a new upload starts and keeps recent ones', async () => {
    const now = PICTURE_KEEP_MS + 1000;
    h.docs.set('users/u1/claude_pictures/old', {
      uid: 'u1',
      driveId: 'd-old',
      createdAt: 10,
    });
    h.docs.set('users/u1/claude_pictures/new', {
      uid: 'u1',
      driveId: 'd-new',
      createdAt: now - 5,
    });
    h.docs.set('users/u2/claude_pictures/other', {
      uid: 'u2',
      driveId: 'd-other',
      createdAt: 10,
    });

    await issueUploadTicket(ctx, now);

    expect(h.trashed).toEqual(['d-old']);
    expect(h.docs.has('users/u1/claude_pictures/old')).toBe(false);
    expect(h.docs.has('users/u1/claude_pictures/new')).toBe(true);
    expect(h.docs.has('users/u2/claude_pictures/other')).toBe(true);
  });

  it('keeps the doc when Drive would not trash the file, so a later ticket retries', async () => {
    const now = PICTURE_KEEP_MS + 1000;
    h.docs.set('users/u1/claude_pictures/stuck', {
      uid: 'u1',
      driveId: 'd-stuck',
      createdAt: 10,
    });
    h.docs.set('users/u1/claude_pictures/old', {
      uid: 'u1',
      driveId: 'd-old',
      createdAt: 10,
    });
    h.failTrash = 'd-stuck';

    await issueUploadTicket(ctx, now);

    expect(h.docs.has('users/u1/claude_pictures/stuck')).toBe(true);
    expect(h.docs.has('users/u1/claude_pictures/old')).toBe(false);
  });
});

describe('daily picture sweep (AB-460)', () => {
  const now = PICTURE_KEEP_MS + 1000;
  const token = (uid: string) =>
    uid === 'gone'
      ? Promise.reject(new Error('needs consent'))
      : Promise.resolve(`t-${uid}`);

  it("trashes every teacher's week-old pictures and keeps recent ones", async () => {
    h.docs.set('users/u1/claude_pictures/a', { driveId: 'd-a', createdAt: 10 });
    h.docs.set('users/u2/claude_pictures/b', { driveId: 'd-b', createdAt: 20 });
    h.docs.set('users/u2/claude_pictures/new', {
      driveId: 'd-new',
      createdAt: now - 5,
    });

    const result = await sweepOldPictures(db, now, token);

    expect(h.trashed.sort()).toEqual(['d-a', 'd-b']);
    expect(result).toMatchObject({ trashed: 2, failed: 0 });
    expect(h.docs.has('users/u1/claude_pictures/a')).toBe(false);
    expect(h.docs.has('users/u2/claude_pictures/b')).toBe(false);
    expect(h.docs.has('users/u2/claude_pictures/new')).toBe(true);
  });

  it('keeps the doc and counts the failure when the trash fails', async () => {
    h.docs.set('users/u1/claude_pictures/s', {
      driveId: 'd-stuck',
      createdAt: 10,
    });
    h.failTrash = 'd-stuck';

    await sweepOldPictures(db, now, token);
    await sweepOldPictures(db, now, token);

    expect(h.docs.get('users/u1/claude_pictures/s')?.pruneFailures).toBe(2);
    expect(h.trashed).toEqual([]);
  });

  it('never strikes a picture when only the Drive grant is missing', async () => {
    h.docs.set('users/gone/claude_pictures/g', {
      driveId: 'd-gone',
      createdAt: 10,
    });
    for (let i = 0; i < PRUNE_MAX_FAILURES + 1; i += 1) {
      expect(await sweepOldPictures(db, now, token)).toMatchObject({
        skipped: 1,
        failed: 0,
      });
    }
    expect(
      h.docs.get('users/gone/claude_pictures/g')?.pruneFailures
    ).toBeUndefined();
  });

  it('lets the per-upload prune retry a given-up picture with its good token', async () => {
    h.docs.set('users/u1/claude_pictures/s', {
      driveId: 'd-was-stuck',
      createdAt: 10,
      pruneFailures: PRUNE_MAX_FAILURES,
    });

    await issueUploadTicket(ctx, now);

    expect(h.trashed).toEqual(['d-was-stuck']);
    expect(h.docs.has('users/u1/claude_pictures/s')).toBe(false);
  });

  it('reads past a full page of stuck pictures in the per-upload prune', async () => {
    for (let i = 0; i < 25; i += 1)
      h.docs.set(`users/u1/claude_pictures/s${i}`, {
        driveId: `d-stuck-${i}`,
        createdAt: 10 + i,
      });
    h.docs.set('users/u1/claude_pictures/ok', {
      driveId: 'd-ok',
      createdAt: 100,
    });
    h.failTrash = 'd-stuck';

    await issueUploadTicket(ctx, now);

    expect(h.trashed).toEqual(['d-ok']);
  });

  it('does not let given-up pictures fill the sweep cap', async () => {
    for (let i = 0; i < SWEEP_MAX_DOCS + 5; i += 1)
      h.docs.set(`users/u1/claude_pictures/s${String(i).padStart(5, '0')}`, {
        driveId: `d-stuck-${i}`,
        createdAt: 10,
        pruneFailures: PRUNE_MAX_FAILURES,
      });
    h.docs.set('users/u2/claude_pictures/ok', {
      driveId: 'd-ok',
      createdAt: 50,
    });

    const result = await sweepOldPictures(db, now, token);

    expect(h.trashed).toEqual(['d-ok']);
    expect(result).toMatchObject({ trashed: 1, failed: 0 });
  });

  it('stops trying a picture after repeated failures', async () => {
    h.docs.set('users/u1/claude_pictures/s', {
      driveId: 'd-stuck',
      createdAt: 10,
      pruneFailures: PRUNE_MAX_FAILURES,
    });
    h.failTrash = 'd-stuck';

    const result = await sweepOldPictures(db, now, token);

    expect(result).toMatchObject({ scanned: 1, trashed: 0, failed: 0 });
    expect(h.docs.get('users/u1/claude_pictures/s')?.pruneFailures).toBe(
      PRUNE_MAX_FAILURES
    );
  });

  it('reads past the first page', async () => {
    for (let i = 0; i < 205; i += 1)
      h.docs.set(`users/u1/claude_pictures/p${i}`, {
        driveId: `d${i}`,
        createdAt: 10 + i,
      });

    const result = await sweepOldPictures(db, now, token);

    expect(result).toMatchObject({ scanned: 205, trashed: 205 });
  });
});

describe('savePictureUpload', () => {
  const start = async () => (await issueUploadTicket(ctx, 0)).ticket;

  it('saves a PNG to Drive and returns its ref', async () => {
    const ticket = await start();
    const out = await savePictureUpload(
      db,
      { ticket, body: PNG, fileName: 'Cell%20diagram.png' },
      10
    );
    expect(out.status).toBe(200);
    const ref = (out.body as { ref: string }).ref;
    expect(isPictureRef(ref)).toBe(true);
    expect(h.uploads).toEqual([
      { name: 'Cell diagram.png', type: 'image/png', bytes: PNG.length },
    ]);
    const picture = await resolvePicture(ctx, ref);
    expect(picture).toMatchObject({ uid: 'u1', driveId: 'drive-1' });
  });

  it('rejects an unknown or expired ticket', async () => {
    expect(
      (await savePictureUpload(db, { ticket: 'x'.repeat(40), body: PNG }))
        .status
    ).toBe(401);
    const ticket = await start();
    expect(
      (await savePictureUpload(db, { ticket, body: PNG }, UPLOAD_TICKET_MS + 1))
        .status
    ).toBe(401);
  });

  it('stops after the ticket is used up', async () => {
    const ticket = await start();
    h.docs.set(ticketPath(ticket), {
      ...h.docs.get(ticketPath(ticket)),
      uses: MAX_UPLOADS_PER_TICKET,
    });
    expect((await savePictureUpload(db, { ticket, body: PNG }, 1)).status).toBe(
      401
    );
  });

  it('refuses a disconnected grant', async () => {
    const ticket = await start();
    h.docs.set('users/u1/mcp_grants/g1', { revokedAt: 5 });
    expect((await savePictureUpload(db, { ticket, body: PNG }, 1)).status).toBe(
      403
    );
    expect(h.uploads).toHaveLength(0);
  });

  it('does not count a rejected post against the ticket', async () => {
    const ticket = await start();
    await savePictureUpload(db, { ticket, body: Buffer.from('%PDF-1.4') }, 1);
    await savePictureUpload(db, { ticket, body: undefined }, 1);
    expect(h.docs.get(ticketPath(ticket))?.uses).toBe(0);
    await savePictureUpload(db, { ticket, body: PNG }, 1);
    expect(h.docs.get(ticketPath(ticket))?.uses).toBe(1);
  });

  it('gives a saved picture a TTL', async () => {
    const ticket = await start();
    const out = await savePictureUpload(db, { ticket, body: PNG }, 10);
    const id = (out.body as { ref: string }).ref.slice('picture:'.length);
    const doc = h.docs.get(`users/u1/claude_pictures/${id}`);
    expect((doc?.expireAt as { toMillis(): number }).toMillis()).toBe(
      10 + PICTURE_DOC_TTL_MS
    );
  });

  it('refuses files that are not pictures or are too big', async () => {
    const ticket = await start();
    expect(
      (
        await savePictureUpload(
          db,
          { ticket, body: Buffer.from('%PDF-1.4') },
          1
        )
      ).status
    ).toBe(415);
    expect(
      (
        await savePictureUpload(
          db,
          { ticket, body: Buffer.alloc(9 * 1024 * 1024) },
          1
        )
      ).status
    ).toBe(413);
    expect(h.uploads).toHaveLength(0);
  });
});

describe('resolvePicture', () => {
  it("never resolves another teacher's picture", async () => {
    h.docs.set('users/u1/claude_pictures/AAAAAAAAAAAAAAAA', {
      uid: 'u2',
      driveId: 'd',
    });
    await expect(
      resolvePicture(ctx, 'picture:AAAAAAAAAAAAAAAA')
    ).rejects.toThrow(/No picture matches/);
    await expect(resolvePicture(ctx, 'picture:bad')).rejects.toThrow(
      /not a picture ref/
    );
  });
});

describe('cleanName', () => {
  it('keeps a readable name with the real extension', () => {
    expect(cleanName('a/b:c.JPG', 'f', 'image/png')).toBe('a_b_c.png');
    expect(cleanName(undefined, 'picture-1', 'image/webp')).toBe(
      'picture-1.webp'
    );
    expect(cleanName('%E0%A4', 'f', 'image/gif')).toBe('%E0%A4.gif');
  });
});

const seedPicture = (id: string, driveId: string, bytes = 100) =>
  h.docs.set(`users/u1/claude_pictures/${id}`, {
    uid: 'u1',
    driveId,
    mimeType: 'image/png',
    name: `${driveId}.png`,
    bytes,
    createdAt: 1,
  });

describe('copyPicturesTo', () => {
  it('copies into the named Assets folder and trashes all when one fails', async () => {
    seedPicture('AAAAAAAAAAAAAAAA', 'd1');
    seedPicture('BBBBBBBBBBBBBBBB', 'd2');
    const out = await copyPicturesTo(ctx, 'tok', 'QuizStimuli', [
      'picture:AAAAAAAAAAAAAAAA',
      'picture:BBBBBBBBBBBBBBBB',
    ]);
    expect(out.map((c) => c.driveId)).toEqual(['copy-of-d1', 'copy-of-d2']);
    expect(h.copies.every((c) => c.folder === 'QuizStimuli')).toBe(true);
    h.failCopy = 'd2';
    await expect(
      copyPicturesTo(ctx, 'tok', 'QuizStimuli', [
        'picture:AAAAAAAAAAAAAAAA',
        'picture:BBBBBBBBBBBBBBBB',
      ])
    ).rejects.toThrow(/copy failed/);
    expect(h.trashed).toEqual(['copy-of-d1']);
  });

  it('refuses when the flag is off or a picture is too big', async () => {
    seedPicture('AAAAAAAAAAAAAAAA', 'd1', MAX_CARD_PICTURE_BYTES + 1);
    await expect(
      copyPicturesTo(
        ctx,
        'tok',
        'FlashcardImages',
        ['picture:AAAAAAAAAAAAAAAA'],
        MAX_CARD_PICTURE_BYTES
      )
    ).rejects.toThrow(/over 5 MB/);
  });
});

describe('checkPictures', () => {
  it('caps pictures per call', async () => {
    const refs = Array.from({ length: 21 }, () => 'picture:AAAAAAAAAAAAAAAA');
    await expect(copyPicturesTo(ctx, 'tok', 'X', refs)).rejects.toThrow(
      /at most 20/
    );
  });
});

describe('applyCardPictures', () => {
  it('sets, keeps and clears card pictures', async () => {
    seedPicture('AAAAAAAAAAAAAAAA', 'd1');
    const kept = 'https://lh3.googleusercontent.com/d/kept-file-id';
    const cards: { termImageUrl?: string; definitionImageUrl?: string }[] = [
      { termImageUrl: kept, definitionImageUrl: kept },
      { termImageUrl: kept },
    ];
    const discard = await applyCardPictures(
      ctx,
      [
        { definition_picture: 'picture:AAAAAAAAAAAAAAAA' },
        { term_picture: null },
      ],
      cards
    );
    expect(cards).toEqual([
      {
        termImageUrl: kept,
        definitionImageUrl: 'https://lh3.googleusercontent.com/d/copy-of-d1',
      },
      {},
    ]);
    expect(h.copies).toEqual([{ folder: 'FlashcardImages', source: 'd1' }]);
    await discard();
    expect(h.trashed).toEqual(['copy-of-d1']);
  });

  it('copies nothing when no picture changes', async () => {
    const discard = await applyCardPictures(ctx, [{}], [{}]);
    await discard();
    expect(h.copies).toHaveLength(0);
  });
});
