import { beforeEach, describe, expect, it, vi } from 'vitest';

const callable = vi.hoisted(() => vi.fn());
vi.mock('@/config/firebase', () => ({ functions: {} }));
vi.mock('firebase/functions', () => ({
  httpsCallable: () => callable,
}));

import type { GoogleDriveService } from '@/utils/googleDriveService';
import type { SupportNoteRow } from './contract';
import { needsDrive, saveSupportNote, threadSupportNotes } from './notes';

const NOW = Date.UTC(2026, 11, 2, 14, 5);

function drive() {
  const uploadFile = vi.fn(() => Promise.resolve({ id: 'file-1' }));
  const trashFile = vi.fn(() => Promise.resolve());
  const makePublic = vi.fn();
  return {
    service: {
      uploadFile,
      trashFile,
      makePublic,
    } as unknown as GoogleDriveService,
    uploadFile,
    trashFile,
    makePublic,
  };
}

beforeEach(() => {
  callable.mockReset();
});

describe('saveSupportNote', () => {
  it('saves the text as a private file with no student in its name, then sends only the file id', async () => {
    callable.mockResolvedValue({ data: { id: 'n1' } });
    const d = drive();
    await saveSupportNote(
      d.service,
      { studentSourcedId: 's1', text: '  Ana needs more time.  ' },
      NOW
    );
    const [blob, name, folder] = d.uploadFile.mock.calls[0] as unknown as [
      Blob,
      string,
      string,
    ];
    expect(await blob.text()).toBe('Ana needs more time.');
    expect(blob.type).toBe('text/plain');
    expect(name).toBe('Support note 2026-12-02 14.05.txt');
    expect(folder).toBe('Caseload');
    expect(d.makePublic).not.toHaveBeenCalled();
    expect(callable).toHaveBeenCalledWith({
      studentSourcedId: 's1',
      driveFileId: 'file-1',
    });
    expect(JSON.stringify(callable.mock.calls)).not.toContain('Ana');
  });

  it('passes the chosen teachers and the note a reply answers', async () => {
    callable.mockResolvedValue({ data: { id: 'n2' } });
    const d = drive();
    await saveSupportNote(d.service, {
      studentSourcedId: 's1',
      text: 'x',
      teacherUids: ['t1'],
      replyTo: 'n1',
    });
    expect(callable).toHaveBeenCalledWith({
      studentSourcedId: 's1',
      driveFileId: 'file-1',
      teacherUids: ['t1'],
      replyTo: 'n1',
    });
  });

  it('moves the file to the trash when the note is refused', async () => {
    const refused = Object.assign(new Error('no'), {
      details: { reason: 'needs-drive' },
    });
    callable.mockRejectedValue(refused);
    const d = drive();
    const caught: unknown = await saveSupportNote(d.service, {
      studentSourcedId: 's1',
      text: 'x',
    }).catch((err: unknown) => err);
    expect(caught).toBe(refused);
    expect(d.trashFile).toHaveBeenCalledWith('file-1');
    expect(needsDrive(refused)).toBe(true);
    expect(needsDrive(new Error('other'))).toBe(false);
  });
});

describe('threadSupportNotes', () => {
  const row = (id: string, at: number, replyTo: string | null = null) =>
    ({ id, at, replyTo }) as SupportNoteRow;

  it('lists notes newest first with replies oldest first', () => {
    const threads = threadSupportNotes([
      row('a', 1),
      row('b', 5),
      row('a2', 4, 'a'),
      row('a1', 2, 'a'),
      row('lost', 3, 'gone'),
    ]);
    expect(threads.map((t) => t.note.id)).toEqual(['b', 'a']);
    expect(threads[1].replies.map((r) => r.id)).toEqual(['a1', 'a2']);
  });
});
