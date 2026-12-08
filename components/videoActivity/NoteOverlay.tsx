// A note stop over the paused video: text only, then Continue (docs/plans/IMPORT.md D32).
import { Button } from '@/components/common/Button';
import { tourAttr } from '@/config/tourAnchors';
import React from 'react';
import { StickyNote } from 'lucide-react';
import type { VideoActivityNote } from '@/types';
import { StopPicture } from './StopPicture';

export const NoteOverlay: React.FC<{
  note: VideoActivityNote;
  onContinue: () => void;
}> = ({ note, onContinue }) => (
  <div
    role="dialog"
    aria-label="Note"
    className="w-full max-w-xl bg-white rounded-2xl shadow-2xl p-5 sm:p-6 flex flex-col gap-4"
  >
    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-700">
      <StickyNote className="w-4 h-4" aria-hidden />
      Note
    </div>
    <p className="text-base sm:text-lg text-slate-800 whitespace-pre-wrap wrap-break-word">
      {note.text}
    </p>
    <StopPicture fileId={note.imageDriveFileId} className="max-h-72" />
    <Button
      {...tourAttr('student.video-activity.note-continue')}
      type="button"
      autoFocus
      onClick={onContinue}
      textCase="sentence"
      size="sm"
      shape="xl"
      className="self-end"
    >
      Continue
    </Button>
  </div>
);
