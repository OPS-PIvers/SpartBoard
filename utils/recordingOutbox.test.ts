import { describe, it, expect } from 'vitest';
import {
  memoryRecordingOutbox,
  parseOutboxEntry,
  RECORDING_OUTBOX_OTHER_STUDENT_TTL_MS,
  RECORDING_OUTBOX_TTL_MS,
} from './recordingOutbox';

const job = (artifactId: string, studentUid = 'stu-1') => ({
  sessionId: 's1',
  studentUid,
  responseKey: 'r1',
  questionId: 'q1',
  artifactId,
  blob: new Blob(['x']),
  mimeType: 'audio/webm',
});

describe('recording outbox', () => {
  it('lists only this student, and drops a sent recording', async () => {
    const outbox = memoryRecordingOutbox();
    await outbox.put(job('a1'), 0);
    await outbox.put(job('a2', 'other'), 0);
    expect((await outbox.list('stu-1', 1)).map((e) => e.artifactId)).toEqual([
      'a1',
    ]);
    await outbox.remove('a1');
    expect(await outbox.list('stu-1', 1)).toEqual([]);
  });

  it('drops a recording older than the hold', async () => {
    const outbox = memoryRecordingOutbox();
    await outbox.put(job('a1'), 0);
    expect(await outbox.list('stu-1', RECORDING_OUTBOX_TTL_MS)).toEqual([]);
  });

  it("drops another student's stale recording when someone else signs in", async () => {
    const outbox = memoryRecordingOutbox();
    await outbox.put(job('a1', 'other'), 0);
    const t = RECORDING_OUTBOX_OTHER_STUDENT_TTL_MS;
    expect(await outbox.list('stu-1', t)).toEqual([]);
    expect(await outbox.list('other', t)).toEqual([]);
    await outbox.put(job('a2', 'other'), 0);
    expect((await outbox.list('other', t)).map((e) => e.artifactId)).toEqual([
      'a2',
    ]);
  });

  it("keeps another student's recording younger than the shorter hold", async () => {
    const outbox = memoryRecordingOutbox();
    await outbox.put(job('a1', 'other'), 0);
    const t = RECORDING_OUTBOX_OTHER_STUDENT_TTL_MS - 1;
    expect(await outbox.list('stu-1', t)).toEqual([]);
    expect((await outbox.list('other', t)).map((e) => e.artifactId)).toEqual([
      'a1',
    ]);
  });

  it('rejects malformed records', () => {
    expect(parseOutboxEntry({ ...job('a1'), savedAt: 1 })).not.toBeNull();
    expect(parseOutboxEntry({ ...job('a1') })).toBeNull();
    expect(parseOutboxEntry({ ...job(''), savedAt: 1 })).toBeNull();
    expect(
      parseOutboxEntry({ ...job('a1'), blob: 'x', savedAt: 1 })
    ).toBeNull();
  });
});
