// A note stop over the paused video: text only, then Continue (docs/plans/IMPORT.md D32).
import { tourAttr } from '@/config/tourAnchors';
import React from 'react';
import { StickyNote } from 'lucide-react';
import type { VideoActivityNote } from '@/types';
import { StopPicture } from './StopPicture';
import { SectionLabel } from '@/components/common/SectionLabel';

export const NoteOverlay: React.FC<{
  note: VideoActivityNote;
  onContinue: () => void;
}> = ({ note, onContinue }) => (
  <div
    role="dialog"
    aria-label="Note"
    className="w-full max-w-xl bg-white rounded-2xl shadow-2xl p-5 sm:p-6 flex flex-col gap-4"
  >
    <SectionLabel
      as="div"
      size="xs"
      tracking="wider"
      tone="warn"
      block={false}
      className="flex items-center gap-2"
    >
      <StickyNote className="w-4 h-4" aria-hidden />
      Note
    </SectionLabel>
    <p className="text-base sm:text-lg text-slate-800 whitespace-pre-wrap wrap-break-word">
      {note.text}
    </p>
    <StopPicture fileId={note.imageDriveFileId} className="max-h-72" />
    <button
      {...tourAttr('student.video-activity.note-continue')}
      type="button"
      autoFocus
      onClick={onContinue}
      className="self-end px-6 py-2.5 bg-brand-blue-primary text-white font-bold rounded-xl active:scale-95 transition-transform focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/50 focus-visible:ring-offset-2"
    >
      Continue
    </button>
  </div>
);
