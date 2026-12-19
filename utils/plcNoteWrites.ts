import { serverTimestamp } from 'firebase/firestore';
import { callPlcSettings } from '@/utils/plcSettingsClient';
import type { Plc, PlcNoteBlock } from '@/types';
import { parseNoteBlocks, sanitizeBlocksForWrite } from '@/utils/plcNoteBlocks';
import { plcNotesMutate } from '@/utils/plcNotesWrite';

export async function mutateNoteBlocks(
  plcId: string,
  noteId: string,
  uid: string,
  fn: (blocks: PlcNoteBlock[]) => PlcNoteBlock[]
): Promise<void> {
  await plcNotesMutate(plcId, 'notes', noteId, (data) => {
    if (!data) throw new Error('Note not found');
    const fields: Record<string, unknown> = {
      blocks: sanitizeBlocksForWrite(fn(parseNoteBlocks(data.blocks))),
      lastEditedBy: uid,
      lastEditedAt: serverTimestamp(),
    };
    if (typeof data.version === 'number') fields.version = data.version + 1;
    return { write: { op: 'update', fields }, result: undefined };
  });
}

export interface PlannedMeetingNote {
  id: string;
  title: string;
  body: string;
  blocks: PlcNoteBlock[];
  meetingAt: number;
}

export type EnsureMeetingNoteResult = 'created' | 'restored' | 'existing';

export async function ensureMeetingNote(
  plcId: string,
  uid: string,
  planned: PlannedMeetingNote
): Promise<EnsureMeetingNoteResult> {
  return plcNotesMutate<EnsureMeetingNoteResult>(
    plcId,
    'notes',
    planned.id,
    (data) => {
      if (data) {
        if (data.deletedAt == null) return { write: null, result: 'existing' };
        const fields: Record<string, unknown> = {
          deletedAt: null,
          meetingAt: planned.meetingAt,
          lastEditedBy: uid,
          lastEditedAt: serverTimestamp(),
        };
        if (typeof data.version === 'number') fields.version = data.version + 1;
        return { write: { op: 'update', fields }, result: 'restored' };
      }
      return {
        write: {
          op: 'create',
          fields: {
            id: planned.id,
            title: planned.title,
            body: planned.body,
            kind: 'meeting',
            meetingAt: planned.meetingAt,
            blocks: sanitizeBlocksForWrite(planned.blocks),
            actionItems: [],
            createdBy: uid,
            createdAt: serverTimestamp(),
            lastEditedBy: uid,
            lastEditedAt: serverTimestamp(),
            version: 0,
          },
        },
        result: 'created',
      };
    }
  );
}

export async function saveTeamMeetingNoteTemplate(
  plc: Pick<Plc, 'id'>,
  markdown: string | null
): Promise<void> {
  await callPlcSettings({
    action: 'setMeetingNoteTemplate',
    plcId: plc.id,
    markdown,
  });
}
