// Phones: the section's folder list opens as a bottom sheet from a Folders bar.
import React, { useEffect, useState } from 'react';
import { ChevronDown, Folder, X } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';

export const PhoneFolderSheet: React.FC<{
  setSlot: (node: HTMLElement | null) => void;
}> = ({ setSlot }) => {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState<HTMLElement | null>(null);
  // The list is portaled in from the section, so React clicks never reach this sheet.
  useEffect(() => {
    if (!sheet) return undefined;
    const close = (e: MouseEvent) => {
      if ((e.target as Element).closest('[data-closes-sheet]')) setOpen(false);
    };
    sheet.addEventListener('click', close);
    return () => sheet.removeEventListener('click', close);
  }, [sheet]);
  return (
    <div className="border-b border-slate-200 bg-white px-2 py-1.5 md:hidden has-[[data-folder-slot]:empty]:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        {...tourAttr('library-page.folders')}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex h-9 items-center gap-2 rounded-lg px-3 text-[13px] font-semibold text-slate-700 hover:bg-slate-100"
      >
        <Folder className="h-4 w-4 text-slate-400" aria-hidden />
        Folders
        <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden />
      </button>
      {open && (
        <div
          className="fixed inset-0 z-modal bg-slate-900/40"
          onClick={() => setOpen(false)}
          aria-hidden
        />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Folders"
        className={
          open
            ? 'fixed inset-x-0 bottom-0 z-modal flex max-h-[75dvh] flex-col rounded-t-2xl bg-white shadow-2xl'
            : 'hidden'
        }
        ref={setSheet}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-100 pl-5 pr-2">
          <span className="text-sm font-bold text-slate-800">Folders</span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            {...tourAttr('library-page.folders-close')}
            aria-label="Close"
            title="Close"
            className="relative touch-target-expand grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div
          ref={setSlot}
          data-folder-slot
          className="min-h-0 overflow-y-auto px-2 pb-8 pt-1"
        />
      </div>
    </div>
  );
};
